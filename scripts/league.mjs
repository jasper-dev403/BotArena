import { decisionTimeout } from "../src/games/snake/protocol.ts";
import { gzipSync } from "node:zlib";
import {
  jobAdmission,
  current,
  fixtures,
  listEntries,
  summarize,
} from "../server/league.mjs";
import { submitted } from "./roundrobin.mjs";

function review(db, id, status, official = false) {
  db.prepare(
    "INSERT OR REPLACE INTO reviews(entry,status,official) VALUES(?,?,?)",
  ).run(id, status, Number(official));
}

// Every publication is atomic. Retained fixtures point at their original replay records.
export function publish(db, game, request, token) {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (
      token &&
      !db
        .prepare(
          "SELECT 1 FROM jobs WHERE game=? AND state='running' AND token=? AND done=total",
        )
        .get(game.id, token)
    )
      throw Error("Job paused or incomplete");
    const old = current(db, game);
    const { action, id, revision } = request;
    if (revision !== (old?.revision ?? 0))
      throw Error("Standings changed. Refresh and try again.");
    const entries = listEntries(db, game);
    const entry = entries.find((e) => e.id === id);
    const active = entries.filter((e) => e.status === "active");
    if (action === "initialize" && old) throw Error("Already initialized");
    if (
      ![
        "initialize",
        "rebuild",
        "extend",
        "approve",
        "remove",
        "reject",
        "restore",
        "clearBadge",
        "rankModel",
      ].includes(action)
    )
      throw Error("Unknown action");
    const candidates = new Set();
    const { ids, replace } = jobAdmission(entries, game, request);
    if (ids.length) {
      const official = action !== "approve";
      if (official && !token)
        throw Error("Rank models through the tournament worker.");
      if (
        request.draftIds &&
        (JSON.stringify(ids) !== JSON.stringify(request.ids) ||
          JSON.stringify(replace) !== JSON.stringify(request.replace))
      )
        throw Error("Draft changed. Discard and start again.");
      for (const prior of replace) {
        review(db, prior, "removed");
        db.prepare("DELETE FROM verified_models WHERE entry=?").run(prior);
      }
      for (const next of ids) {
        candidates.add("script-" + next);
        review(db, next, "active", official);
        if (official)
          db.prepare("INSERT OR REPLACE INTO verified_models VALUES(?,?)").run(
            next,
            entries.find((e) => e.id === next).label,
          );
      }
    }
    if (["remove", "clearBadge", "reject", "restore"].includes(action)) {
      if (!entry) throw Error("Unknown entry");
      const expected = {
        remove: ["active"],
        clearBadge: ["active"],
        reject: ["pending"],
        restore: ["rejected", "removed"],
      };
      if (!expected[action].includes(entry.status))
        throw Error("Refresh the queue");
      if (
        action === "restore" &&
        entry.slot &&
        entries.some(
          (e) =>
            e.status === "pending" &&
            e.label?.toLowerCase() === entry.label.toLowerCase() &&
            (e.slot === entry.slot || e.label !== entry.label),
        )
      )
        throw Error("This output already has a draft. Archive it first.");
      const targets =
        entry.official && entry.slot
          ? active.filter((e) => e.official && e.model === entry.model)
          : [entry];
      if (action === "clearBadge" && (!entry.official || entry.slot))
        throw Error("Only legacy badges can be cleared.");
      for (const target of targets) {
        db.prepare("DELETE FROM verified_models WHERE entry=?").run(target.id);
        review(
          db,
          target.id,
          {
            clearBadge: "active",
            reject: "rejected",
            restore: "pending",
            remove: "removed",
          }[action],
        );
      }
      if (action !== "remove") {
        db.prepare(
          "UPDATE league SET revision=revision+1,updated=CURRENT_TIMESTAMP WHERE game=?",
        ).run(game.id);
        db.exec("COMMIT");
        return { played: 0 };
      }
    }
    if (!old && action === "initialize" && request.importRun) {
      const r = db
        .prepare("SELECT * FROM runs WHERE id=? AND game=? AND version=?")
        .get(request.importRun, game.id, game.version);
      if (!r) throw Error("Incompatible archive");
      for (const bot of JSON.parse(r.roster))
        if (bot.id.startsWith("script-"))
          review(db, Number(bot.id.slice(7)), "active");
    }
    const imported = request.importRun
      ? db.prepare("SELECT * FROM runs WHERE id=?").get(request.importRun)
      : null;
    const seeds =
      action === "rebuild" || action === "extend"
        ? request.seeds
        : (imported?.seeds ?? old?.seeds ?? 3);
    if (!Number.isInteger(seeds) || seeds < 1 || seeds > 100)
      throw Error("Use 1–100 seeds");
    if (action === "extend" && (!token || seeds <= old.seeds))
      throw Error(
        "Extend through the tournament worker with a higher seed count.",
      );
    // Existing output text and stored prompt stay intact across the timing upgrade.
    if (
      action === "rebuild" &&
      old?.version === "snake-v8-2" &&
      game.version === "snake-v8-3"
    )
      db.prepare("UPDATE entries SET version=? WHERE game=? AND version=?").run(
        game.version,
        game.id,
        old.version,
      );
    const bots = [
      ...game.builtins,
      ...listEntries(db, game)
        .filter((e) => e.status === "active")
        .map((e) => submitted(db, game, e.id)),
    ];
    const reusable = action === "rebuild" ? null : (old ?? imported);
    if (reusable) {
      const previous = JSON.parse(reusable.roster);
      if (
        reusable.version !== game.version ||
        bots.some((b) => {
          const prior = previous.find((p) => p.id === b.id);
          return prior
            ? prior.source.replaceAll("\r", "") !==
                b.source.replaceAll("\r", "")
            : !candidates.has(b.id);
        })
      )
        throw Error("Rules or controller changed. Rebuild the board first.");
    }
    const run = Number(
      db
        .prepare(
          "INSERT INTO runs(game,version,seeds,roster,standings,prompt) VALUES(?,?,?,?,?,?)",
        )
        .run(
          game.id,
          game.version,
          seeds,
          JSON.stringify(bots),
          "[]",
          game.prompt,
        ).lastInsertRowid,
    );
    const record = db.prepare(
      "INSERT INTO matches(run,seed,a,b,outcome,reason,turns,failures,replay) VALUES(?,?,?,?,?,?,?,?,?)",
    );
    const link = db.prepare("INSERT INTO fixtures VALUES(?,?)");
    const metrics = db.prepare("INSERT INTO telemetry VALUES(?,?)");
    const prior = imported
      ? db
          .prepare("SELECT id,a,b,seed FROM matches WHERE run=?")
          .all(imported.id)
      : reusable
        ? fixtures(db, old.run)
        : [];
    const history = new Map(
      prior.map((m) => [JSON.stringify([m.a, m.b, m.seed]), m.id]),
    );
    const checkpoint = db.prepare(
      "SELECT * FROM checkpoints WHERE game=? AND seed=? AND a=? AND b=?",
    );
    let played = 0;
    for (let seed = 0; seed < seeds; seed++)
      for (const a of bots)
        for (const b of bots) {
          if (a.id === b.id) continue;
          let match = history.get(JSON.stringify([a.id, b.id, seed]));
          if (!match && token) {
            const m = checkpoint.get(game.id, seed, a.id, b.id);
            if (!m) throw Error("Missing checkpoint");
            match = Number(
              record.run(
                run,
                seed,
                a.id,
                b.id,
                m.outcome,
                m.reason,
                m.turns,
                m.failures,
                m.replay,
              ).lastInsertRowid,
            );
            metrics.run(match, m.metrics);
            played++;
          }
          if (!match) {
            const result = game.play([a, b], seed, true);
            const end = result.frames.at(-1);
            if (
              action === "approve" &&
              end.tick === 0 &&
              result.failures[a.id === "script-" + id ? 0 : 1] &&
              result.failures[a.id === "script-" + id ? 0 : 1] !==
                decisionTimeout
            )
              throw Error(
                "First decision failed. Inspect the entry before approving.",
              );
            match = Number(
              record.run(
                run,
                seed,
                a.id,
                b.id,
                end.outcome,
                end.reason,
                end.tick,
                JSON.stringify(result.failures),
                gzipSync(JSON.stringify(result.frames), { level: 1 }),
              ).lastInsertRowid,
            );
            metrics.run(match, JSON.stringify(result.metrics));
            played++;
          }
          link.run(run, match);
        }
    const all = fixtures(db, run);
    if (all.length !== bots.length * (bots.length - 1) * seeds)
      throw Error("Incomplete schedule");
    db.prepare("UPDATE runs SET standings=? WHERE id=?").run(
      JSON.stringify(summarize(bots, all)),
      run,
    );
    db.prepare(
      "INSERT OR REPLACE INTO league(game,run,revision) VALUES(?,?,?)",
    ).run(game.id, run, revision + 1);
    if (token) {
      db.prepare(
        "UPDATE jobs SET state='complete',updated=?,detail='Standings saved locally' WHERE game=?",
      ).run(Date.now(), game.id);
      db.prepare("DELETE FROM checkpoints WHERE game=?").run(game.id);
    }
    db.exec("COMMIT");
    return { played, total: all.length };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
