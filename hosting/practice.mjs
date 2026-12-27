// Deployed separately from the submission inbox. No owner token or D1 binding.
import { humanMatch, turnLimit } from "../src/games/snake/match.ts";
import { protocol } from "../src/games/snake/protocol.ts";
import { players, revision, playerKeys } from "../work/practice/players.mjs";
const dirs = ["up", "down", "left", "right"];
const response = (data, status = 200) => Response.json(data, { status });
const conflict = () =>
  response(
    { error: "This game has expired or changed. Restart to play again." },
    409,
  );
const lifetime = 60 * 60 * 1000;

// Keep just the move pairs, enough to rebuild the board after eviction.
// Never run the opponent again for turns that have already happened.
export class SnakePractice {
  constructor(state) {
    this.state = state;
  }
  async alarm() {
    this.live = null;
    await this.state.storage.deleteAll();
  }
  async fetch(request) {
    const { id, seed, tick, direction } = await request.json();
    return this.state.blockConcurrencyWhile(async () => {
      const store = this.state.storage;
      let record = await store.get("match");
      if (!record) {
        if (tick !== 0) return conflict();
        record = {
          id,
          seed,
          revision: playerKeys[id],
          history: "",
          expires: Date.now() + lifetime,
        };
        await store.setAlarm(record.expires);
      }
      if (
        id !== record.id ||
        seed !== record.seed ||
        record.revision !== playerKeys[id] ||
        Date.now() >= record.expires
      )
        return conflict();
      if (
        tick === record.history.length - 1 &&
        record.lastDirection === direction
      )
        return response(record.frame);
      if (record.done || tick !== record.history.length) return conflict();
      let live = this.live;
      if (!live || live.tick !== tick || tick === 0) {
        const history = record.history;
        let reply;
        const game = humanMatch(seed, (view) => {
          if (view.tick < history.length)
            return dirs[Number.parseInt(history[view.tick], 16) % 4];
          // Match the tournament's JSON copy boundary. The program never receives the board itself.
          reply = players[id](JSON.parse(JSON.stringify(view)));
          if (!dirs.includes(reply)) throw Error("Invalid move");
          return reply;
        });
        for (const pair of history)
          game.move(dirs[Math.floor(Number.parseInt(pair, 16) / 4)]);
        live = { game, tick, getReply: () => reply };
      }
      const frame = live.game.move(direction);
      if (frame.tick !== tick + 1) {
        this.live = null;
        return response(
          { error: "Opponent failed to move. Try another script." },
          503,
        );
      }
      const pair = dirs.indexOf(direction) * 4 + dirs.indexOf(live.getReply());
      record.history += pair.toString(16);
      record.lastDirection = direction;
      record.frame = frame;
      record.done = frame.outcome !== "playing";
      live.tick++;
      this.live = live;
      await store.put("match", record);
      return response(frame);
    });
  }
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (req.headers.get("Origin") !== env.SITE)
      return new Response(null, { status: 403 });
    const headers = {
      "Access-Control-Allow-Origin": env.SITE,
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    const send = (data, status = 200) =>
      Response.json(data, { status, headers });
    if (req.method === "GET" && path === "/roster")
      return send({
        revision,
        version: protocol.version,
        ids: Object.keys(players).map(Number),
      });
    if (req.method !== "POST" || path !== "/move") return send({}, 404);
    const ip = req.headers.get("CF-Connecting-IP") || "unknown";
    if (!(await env.MOVES.limit({ key: ip })).success)
      return send({ error: "Too many moves. Pause for a few seconds." }, 429);
    if (req.headers.get("Content-Type") !== "application/json" || !req.body)
      return send({}, 400);
    try {
      const reader = req.body.getReader();
      let body = "",
        size = 0;
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if ((size += value.length) > 512) {
          await reader.cancel();
          return send({}, 413);
        }
        body += decoder.decode(value, { stream: true });
      }
      const { id, seed, session, tick, direction, version } = JSON.parse(
        body + decoder.decode(),
      );
      if (
        !Number.isSafeInteger(id) ||
        !Object.hasOwn(players, id) ||
        version !== protocol.version ||
        typeof session !== "string" ||
        !/^[0-9a-f]{32}$/.test(session) ||
        !Number.isInteger(seed) ||
        seed < 0 ||
        seed > 4294967295 ||
        !Number.isInteger(tick) ||
        tick < 0 ||
        tick >= turnLimit ||
        !dirs.includes(direction)
      )
        return send(
          { error: "Invalid or outdated game. Refresh to try again." },
          400,
        );
      if (!tick && !(await env.STARTS.limit({ key: ip })).success)
        return send(
          { error: "Too many new games. Try again in a minute." },
          429,
        );
      const stub = env.GAMES.get(env.GAMES.idFromName(session));
      const result = await stub.fetch("https://game.invalid/move", {
        method: "POST",
        body: JSON.stringify({ id, seed, tick, direction }),
      });
      return send(await result.json(), result.status);
    } catch {
      return send({ error: "Move unavailable. Try again." }, 503);
    }
  },
};
