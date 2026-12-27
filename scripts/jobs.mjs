import { decisionTimeout } from "../src/games/snake/protocol.ts";
import { createHash } from "node:crypto";
import { Worker } from "node:worker_threads";
import { gunzipSync } from "node:zlib";
import { availableParallelism } from "node:os";
import { simulate } from "./simulate.mjs";
import { prioritize } from "./schedule.mjs";
import { createTuner } from "./throughput.mjs";
import { previousGames } from "./reuse.mjs";
import { automaticWorkers, workerLimit } from "../src/workers.ts";
export const defaultWorkers = automaticWorkers(availableParallelism());
function dispatch(worker, pair, seed, report) {
  return new Promise((resolve, reject) => {
    const finish = (error, value) => {
      clearTimeout(timer);
      worker.off("message", message);
      worker.off("exit", exit);
      worker.off("error", fail);
      if (error) reject(error);
      else resolve(value);
    };
    const fail = (e) => finish(e),
      exit = () => fail(Error("Simulation worker stopped"));
    const timer = setTimeout(
      () => fail(Error("Simulation stalled. Resume to retry.")),
      120000,
    );
    function message({ turn, result, waiting }) {
      if (result) return finish(null, result);
      timer.refresh();
      try {
        report(turn, waiting);
      } catch (e) {
        fail(e);
      }
    }
    worker.on("message", message).once("error", fail).once("exit", exit);
    worker.postMessage({
      pair: pair.map(({ id, source, choose }) => ({
        id,
        source: choose ? undefined : source,
      })),
      seed,
    });
  });
}
import { current, listEntries } from "../server/league.mjs";
import { failJob } from "../server/jobs.mjs";
import { submitted } from "./roundrobin.mjs";
import { publish } from "./league.mjs";

// Isolates stay inside explicitly terminated workers, even for a lone game.
export async function fastMatch(pair, seed, report = () => {}) {
  const worker = new Worker(new URL("./match-worker.mjs", import.meta.url), {
    workerData: { practice: true },
  });
  try {
    const { blob, failures, metrics } = await dispatch(
      worker,
      pair,
      seed,
      report,
    );
    return { frames: JSON.parse(gunzipSync(blob)), failures, metrics };
  } finally {
    await worker.terminate();
  }
}

export async function runJob(db, game, token, width = 1) {
  const workers = [];
  let stopped = false;
  const live = db.prepare(
    "SELECT spec FROM jobs WHERE token=? AND game=? AND state='running'",
  );
  function check() {
    if (stopped) throw Error("Stopped");
    const job = live.get(token, game.id);
    if (!job) throw Error("Stopped");
    return job;
  }
  try {
    const spec = JSON.parse(check().spec);
    const old = current(db, game);
    if (spec.revision !== old.revision || spec.version !== game.version)
      throw Error("Rules or roster changed. Discard and start again.");
    const ids = spec.ids ?? (spec.action === "approve" ? [spec.id] : []);
    const candidates = new Set(ids.map((id) => "script-" + id));
    const entries = listEntries(db, game).filter(
      (e) =>
        (e.status === "active" && !spec.replace?.includes(e.id)) ||
        ids.includes(e.id),
    );
    const bots = [
      ...game.builtins,
      ...entries.map((e) => submitted(db, game, e.id)),
    ];
    // Prevent a resumed rebuild mixing games from different controller implementations.
    const fingerprint = (bots) =>
      createHash("sha256")
        .update(
          JSON.stringify(
            bots.map((b) => [b.id, b.source.replaceAll("\r", "")]),
          ),
        )
        .digest("hex");
    const signature = fingerprint(bots);
    const original = spec.expanding
      ? fingerprint(
          bots.filter(
            (b) => !spec.expanding.some((id) => b.id === "script-" + id),
          ),
        )
      : signature;
    if (spec.signature && spec.signature !== original)
      throw Error("Controller code changed. Discard and start again.");
    const incremental = candidates.size > 0 && spec.action !== "rebuild";
    const seeds = incremental ? old.seeds : spec.seeds;
    const reuse = incremental
      ? previousGames(db, game, old, bots, candidates)
      : undefined;
    const saved = db.prepare(
      "SELECT 1 FROM checkpoints WHERE game=? AND seed=? AND a=? AND b=?",
    );
    const insert = db.prepare(
      "INSERT INTO checkpoints VALUES(?,?,?,?,?,?,?,?,?,?)",
    );
    const progress = db.prepare(
      "UPDATE jobs SET detail=?,updated=? WHERE game=? AND token=?",
    );
    function* schedule() {
      for (
        let seed = spec.action === "extend" ? old.seeds : 0;
        seed < seeds;
        seed++
      )
        for (const a of bots)
          for (const b of bots) {
            if (a.id === b.id) continue;
            if (incremental && !candidates.has(a.id) && !candidates.has(b.id))
              continue;
            const key = [game.id, seed, a.id, b.id];
            if (saved.get(...key)) continue;
            yield { a, b, key, seed };
          }
    }
    const adaptive = width === "adaptive";
    if (adaptive)
      width = Math.max(1, Math.min(availableParallelism() - 1, workerLimit));
    if (
      !Number.isInteger(width) ||
      width < 1 ||
      width > workerLimit ||
      (width > 1 && game.id !== "snake")
    )
      throw Error("Invalid worker count");
    // A single iterator assigns each fixture once. Only this coordinator writes SQLite.
    // Long matches can otherwise occupy one lane after every other worker goes idle.
    // Publication uses canonical order regardless of dispatch order.
    function prioritized() {
      const history = db
        .prepare(
          `SELECT a,b,seed,json_extract(t.metrics,'$.ms') AS ms
          FROM fixtures f JOIN matches m ON m.id=f.match
          JOIN telemetry t ON t.match=m.id WHERE f.run=?`,
        )
        .iterate(old.run);
      return prioritize(schedule(), history).values();
    }
    const pending = width > 1 ? prioritized() : schedule(),
      active = new Map();
    const retryGate = new Int32Array(new SharedArrayBuffer(8));
    const tuner = adaptive && width > 1 ? createTuner(width) : null;
    db.prepare("UPDATE jobs SET spec=? WHERE game=? AND token=?").run(
      JSON.stringify({
        ...spec,
        signature,
        expanding: undefined,
        startedAt: spec.startedAt ?? Date.now(),
        width,
        adaptive: Boolean(tuner),
        held: false,
      }),
      game.id,
      token,
    );
    async function lane(index) {
      let worker;
      for (const { a, b, key, seed } of pending) {
        check();
        const prior = reuse?.(a, b, seed);
        if (!prior && width > 1 && !worker) {
          worker = new Worker(new URL("./match-worker.mjs", import.meta.url), {
            workerData: { retryGate, gate: tuner?.gate, index },
          });
          workers.push(worker);
        }
        const pairing = a.name + " vs " + b.name + " · Seed " + seed;
        const started = performance.now();
        function report(turn, waiting) {
          const state = check();
          if (tuner) tuner.hold(Boolean(JSON.parse(state.spec).held));
          tuner?.sample();
          const elapsed = (performance.now() - started) / 1000;
          const rate =
            turn && elapsed > 0 ? ((turn - 1) / elapsed).toFixed(1) : "";
          active.set(
            index,
            pairing +
              (turn
                ? ` · Turn ${turn} · ${waiting ? "waiting" : rate + " turns/s"}`
                : ""),
          );
          progress.run(
            [tuner?.label(), ...active.values()].filter(Boolean).join("\n"),
            Date.now(),
            game.id,
            token,
          );
        }
        report();
        let last = performance.now();
        const result =
          prior ??
          (worker
            ? await dispatch(worker, [a, b], seed, report)
            : simulate(game, [a, b], seed, (tick) => {
                if (performance.now() - last > 850) {
                  report(tick + 1);
                  last = performance.now();
                }
              }));
        active.delete(index);
        const end = result;
        if (end.tick === 0)
          for (const [i, bot] of [a, b].entries()) {
            if (
              candidates.has(bot.id) &&
              result.failures[i] &&
              result.failures[i] !== decisionTimeout
            )
              throw Error(
                bot.name +
                  " failed its first decision (" +
                  result.failures[i] +
                  "). Discard the run and review the script.",
              );
          }
        const blob = result.blob;
        // A match and its progress counter must survive or roll back together.
        db.exec("BEGIN IMMEDIATE");
        try {
          check();
          insert.run(
            ...key,
            end.outcome,
            end.reason,
            end.tick,
            JSON.stringify(result.failures),
            blob,
            JSON.stringify(result.metrics),
          );
          db.prepare("UPDATE jobs SET done=done+1,updated=? WHERE game=?").run(
            Date.now(),
            game.id,
          );
          db.exec("COMMIT");
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      }
      tuner?.drain();
    }
    await Promise.all(Array.from({ length: width }, (_, i) => lane(i)));
    return publish(db, game, spec, token);
  } catch (e) {
    stopped = true;
    failJob(db, game, token, e.message);
    return { error: e.message };
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
  }
}
