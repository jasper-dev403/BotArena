import { rankCommunity, removeCommunity } from "./community-league.mjs";
import { publishResults } from "./pages.mjs";
import { screen } from "./screen.mjs";
import { review } from "./review.mjs";
import { humanSeat } from "./human.mjs";
import { manage } from "./manage.mjs";
import { workerLimit } from "../src/workers.ts";
import { publicRecording } from "./league.mjs";
import { status, control, failJob } from "./jobs.mjs";
import { gate } from "./auth.mjs";
import { board, current, listEntries } from "./league.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { openStore, replay, saveOfficial, saveScript } from "./store.mjs";
const execute = promisify(execFile);
const loopback = new Set(["::1", "127.0.0.1", "::ffff:127.0.0.1"]);

async function body(req, limit = 100000) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("Submission too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

export function install(server, games, db = openStore()) {
  const flags = ["--no-node-snapshot"];
  const environment = (game) => ({
    ARENA_GAME: game.id,
    SystemRoot: process.env.SystemRoot,
  });
  let running = false,
    closed = false;
  const auth = gate(db);
  const human = humanSeat();
  function syncPages() {
    if (!closed) publishResults(db).catch(console.error);
  }
  syncPages();
  function launch(game, token, workers) {
    const workerPromise = execute(
      process.execPath,
      [
        ...flags,
        "--experimental-strip-types",
        "scripts/tournament.mjs",
        "job",
        token,
        ...(workers ? [String(workers)] : []),
      ],
      {
        windowsHide: true,
        env: environment(game),
      },
    );
    // Allow a long tournament to continue while its turn heartbeat advances.
    const watchdog = setInterval(() => {
      if (closed) return;
      const job = db
        .prepare(
          "SELECT updated FROM jobs WHERE game=? AND token=? AND state='running'",
        )
        .get(game.id, token);
      if (!job || Date.now() - job.updated > 120000) workerPromise.child.kill();
    }, 5000);
    watchdog.unref();
    workerPromise
      .finally(() => {
        clearInterval(watchdog);
        syncPages();
      })
      .catch(() => {
        if (!closed)
          failJob(
            db,
            game,
            token,
            "Worker stopped. Resume from the last completed game.",
          );
      });
  }
  async function worker(game, ...args) {
    const stream =
      args[0] === "practice" && typeof args.at(-1) === "object"
        ? args.pop()
        : null;
    let idle, stop;
    if (running) throw Error("Another match or tournament is running.");
    running = true;
    try {
      const execution = execute(
        process.execPath,
        [
          ...flags,
          "--experimental-strip-types",
          "scripts/tournament.mjs",
          ...args,
        ],
        {
          timeout: args[0] === "league" ? 900000 : 0,
          maxBuffer: 16 * 1024 * 1024,
          windowsHide: true,
          env: environment(game),
        },
      );
      if (args[0] === "practice") {
        stop = () => execution.child.kill();
        idle = setTimeout(stop, 120000);
        stream?.once("close", stop);
        let tail = "";
        execution.child.stderr.setEncoding("utf8").on("data", (chunk) => {
          const lines = (tail + chunk).split("\n");
          tail = lines.pop();
          for (const line of lines) {
            const match = /^ARENA_TURN (\d+)$/.exec(line);
            if (!match) continue;
            idle.refresh();
            if (stream && !stream.destroyed)
              stream.write(JSON.stringify({ turn: Number(match[1]) }) + "\n");
          }
        });
      }
      const { stdout } = await execution;
      return JSON.parse(stdout);
    } catch {
      throw Error(
        "Worker failed or timed out. Refresh to check the last completed board.",
      );
    } finally {
      clearTimeout(idle);
      if (stop) stream?.off("close", stop);
      running = false;
    }
  }
  for (const game of games) {
    if (!current(db, game))
      worker(
        game,
        "league",
        JSON.stringify({ action: "initialize", revision: 0 }),
      )
        .then((result) => {
          if (result.error) console.error(result.error);
        })
        .catch(console.error);
  }
  server.httpServer?.once("close", () => {
    closed = true;
    human.close();
    db.close();
  });

  server.middlewares.use("/api", async (req, res) => {
    function send(status, value) {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(value));
    }
    try {
      const host = req.headers.host;
      if (
        !loopback.has(req.socket.remoteAddress) ||
        !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
        (req.headers.origin && req.headers.origin !== "http://" + host) ||
        req.headers["x-botarena"] !== "local"
      )
        return send(403, { error: "Local requests only" });
      const [, gameId, resource, key] = req.url.split("/");
      const game = games.find((g) => g.id === gameId);
      if (!game) return send(404, { error: "Unknown game" });

      const post =
        req.method === "POST" &&
        req.headers["content-type"] === "application/json";
      if (resource === "login" && post) {
        const token = auth.login((await body(req)).code);
        return token
          ? send(200, { token })
          : send(401, {
              error: "Code invalid or expired. Run npm run admin again.",
            });
      }
      const admin = auth.allowed(req.headers.authorization);
      if (resource === "admin") {
        if (!admin) return send(401, { error: "Owner sign-in required" });
        if (post) {
          const data = await body(req, 620000);
          if (data.action === "rankCommunity") {
            if (running || status(db, game)?.state === "running")
              return send(409, {
                error: "Wait for the current evaluation to stop.",
              });
            const abort = new AbortController();
            const cancel = () => abort.abort();
            res.once("close", cancel);
            const limit = setTimeout(cancel, 30 * 60 * 1000);
            running = true;
            try {
              res.writeHead(200, {
                "Content-Type": "application/x-ndjson",
                "Cache-Control": "no-store",
              });
              const result = await rankCommunity(
                db,
                game,
                data.id,
                abort.signal,
                (turn, total) => {
                  if (!res.destroyed)
                    res.write(JSON.stringify({ turn, total }) + "\n");
                },
              );
              return res.end(JSON.stringify({ record: result }) + "\n");
            } finally {
              clearTimeout(limit);
              res.off("close", cancel);
              running = false;
            }
          }
          if (data.action === "removeCommunity") {
            if (running)
              return send(409, {
                error: "Wait for the current evaluation to stop.",
              });
            return send(200, removeCommunity(db, game, data.id));
          }
          if (data.action === "screenCommunity")
            return send(200, await screen(db, game, data.id, data.trial));
          if (
            [
              "importCommunity",
              "listCommunity",
              "dismissCommunity",
              "traffic",
            ].includes(data.action)
          )
            return send(200, await review(db, game, data));
          if (data.action === "saveOfficial")
            return send(201, saveOfficial(db, game, data));
          const { action, id, seeds, revision, name, workers } = data;
          if (action === "logout") {
            auth.logout();
            return send(200, {});
          }
          if (
            workers !== undefined &&
            workers !== "adaptive" &&
            (!Number.isInteger(workers) || workers < 1 || workers > workerLimit)
          )
            return send(400, { error: `Choose 1–${workerLimit} workers.` });
          const spec = { action, id, seeds, revision, draftIds: data.draftIds };
          if (
            [
              "pause",
              "hold",
              "continue",
              "resume",
              "cancel",
              "approve",
              "rankModel",
              "rebuild",
              "extend",
            ].includes(action)
          ) {
            if (running && !["pause", "cancel"].includes(action))
              return send(409, {
                error: "A worker is busy. Try again shortly.",
              });
            const token = control(db, game, spec);
            if (
              ["resume", "approve", "rankModel", "rebuild", "extend"].includes(
                action,
              )
            )
              launch(game, token, workers);
            return send(202, { job: status(db, game) });
          }
          if (action === "rejectPending")
            return send(200, manage(db, game, spec));
          if (["running", "paused", "failed"].includes(status(db, game)?.state))
            return send(409, {
              error: "Finish or discard the current job first.",
            });
          if (["rename", "delete", "hide"].includes(action))
            return send(200, manage(db, game, { ...spec, name }));
          if (!["remove", "clearBadge", "reject", "restore"].includes(action))
            return send(400, { error: "Unknown action" });
          const result = await worker(game, "league", JSON.stringify(spec));
          if (result.error) return send(400, result);
          return send(200, result);
        }
        if (req.method === "GET" && key === "job")
          return send(200, status(db, game));
        if (req.method === "GET")
          return send(200, {
            ...board(db, game, true),
            inbox: Boolean(process.env.INBOX_URL && process.env.INBOX_TOKEN),
            running,
            job: status(db, game),
          });
      }
      const active = listEntries(db, game).filter(
        (e) => !e.quarantined && e.status === "active",
      );
      if (req.method === "GET") {
        if (resource === "overview")
          return send(200, {
            scripts: active.map(({ id, name }) => ({ id, name })),
            running,
          });
        if (resource === "board")
          return send(200, {
            ...board(db, game),
            running: running || status(db, game)?.state === "running",
          });
        const id = Number(key);
        if (Number.isSafeInteger(id)) {
          if (
            resource === "scripts" &&
            (admin || active.some((e) => e.id === id && e.shared))
          ) {
            const row = db
              .prepare(
                "SELECT source,prompts.text AS prompt FROM entries LEFT JOIN prompts ON entry=id WHERE id=? AND game=?",
              )
              .get(id, game.id);
            if (row) return send(200, admin ? row : { source: row.source });
          }
          if (
            resource === "matches" &&
            db
              .prepare(
                "SELECT 1 FROM fixtures JOIN league ON fixtures.run=league.run WHERE league.game=? AND fixtures.match=?",
              )
              .get(game.id, id)
          )
            return send(200, publicRecording(replay(db, game, id), active));
        }
      }
      if (post) {
        const data = await body(req);
        if (running)
          return send(409, {
            error: "An evaluation is running. Please try again shortly.",
          });
        if (resource === "scripts")
          return send(201, {
            id: saveScript(
              db,
              game,
              {
                name: data.name,
                source: data.source,
                kind: data.kind,
                customPrompt: data.customPrompt,
                share: data.share,
                generation: data.generation,
              },
              data.fromFile === true,
            ),
          });
        if (resource === "human" && game.id === "snake") {
          if (status(db, game)?.state === "running")
            return send(409, {
              error: "Ranked games are running. Choose a built-in bot for now.",
            });
          return send(200, await human.move(db, active, data));
        }
        if (resource === "practice") {
          const { players, seed } = data;
          const allowed = new Set([
            ...game.botIds,
            ...active.map((e) => "script-" + e.id),
          ]);
          if (
            !Number.isInteger(seed) ||
            seed < 0 ||
            seed > 4294967295 ||
            !Array.isArray(players) ||
            players.length !== 2 ||
            !players.every((p) => allowed.has(p))
          )
            return send(400, {
              error: "Select two available controllers and a valid seed.",
            });
          const streaming = req.headers.accept === "application/x-ndjson";
          if (streaming) {
            res.writeHead(200, {
              "Content-Type": "application/x-ndjson",
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff",
            });
            res.write('{"turn":0}\n');
          }
          const record = await worker(
            game,
            "practice",
            String(seed),
            ...players,
            ...(streaming ? [res] : []),
          );
          const safe = publicRecording(record, listEntries(db, game));
          if (streaming)
            return res.end(JSON.stringify({ record: safe }) + "\n");
          return send(200, safe);
        }
      }
      send(404, { error: "Unknown request" });
    } catch (e) {
      if (res.headersSent)
        return res.end(JSON.stringify({ error: e.message }) + "\n");
      send(400, { error: e.message });
    }
  });
}
