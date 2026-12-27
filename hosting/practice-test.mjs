import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { protocol } from "../src/games/snake/protocol.ts";
const cfg = JSON.parse(readFileSync("practice.json", "utf8"));
const { entries: scripts, revision } = JSON.parse(
  readFileSync("../work/practice/staged.json", "utf8"),
);
const db = new DatabaseSync("../work/league.sqlite", { readOnly: true });
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: "test",
        modules: true,
        script: readFileSync("../work/practice/build/practice.js", "utf8"),
        bindings: cfg.vars,
        compatibilityDate: cfg.compatibility_date,
        durableObjects: {
          GAMES: { className: "SnakePractice", useSQLite: true },
        },
        ratelimits: {
          MOVES: { namespace_id: "7102", simple: { limit: 1000, period: 60 } },
          STARTS: { namespace_id: "7103", simple: { limit: 100, period: 60 } },
        },
      },
    ],
  }),
);
try {
  const headers = { Origin: cfg.vars.SITE, "Content-Type": "application/json" };
  const get = (path, init) =>
    mf.dispatchFetch("https://example.org/" + path, init);
  const send = (body) =>
    get("move", { method: "POST", headers, body: JSON.stringify(body) });
  assert.equal((await get("roster", {})).status, 403);
  const roster = await (await get("roster", { headers })).json();
  assert.equal(roster.version, protocol.version);
  assert.equal(roster.revision, revision);
  assert.deepEqual(
    roster.ids,
    scripts.map((s) => s.id),
  );
  assert.ok(roster.ids.length > 0);
  let count = 0;
  for (const id of roster.ids) {
    assert.ok(scripts.some((s) => s.id === id));
    const match = db
      .prepare(
        "SELECT m.seed,m.replay FROM matches m JOIN fixtures f ON f.match=m.id JOIN league l ON f.run=l.run WHERE m.b=? AND m.turns>=8 ORDER BY m.id LIMIT 1",
      )
      .get("script-" + id);
    const frames = JSON.parse(gunzipSync(match.replay).toString());
    const session = randomBytes(16).toString("hex");
    const base = { id, session, version: protocol.version, seed: match.seed };
    for (
      let tick = 0;
      tick < (id === 34 ? Math.min(frames.length - 1, 80) : 8);
      tick++
    ) {
      const [x, y] = frames[tick].snakes[0][0],
        [u, v] = frames[tick + 1].snakes[0][0];
      const direction =
        u < x ? "left" : u > x ? "right" : v < y ? "up" : "down";
      const req = { ...base, tick, direction };
      const res = await send(req);
      assert.equal(res.status, 200, "Move rejected for " + id + " at " + tick);
      const state = await res.json();
      assert.deepEqual(
        state,
        frames[tick + 1],
        "Replay diverged for " + id + " at " + tick,
      );
      if (tick === 1) {
        assert.deepEqual(await (await send(req)).json(), state);
        assert.equal((await send({ ...req, tick: 5 })).status, 409);
        assert.equal((await send({ ...req, id: -1 })).status, 400);
      }
      count++;
    }
  }
  console.log(
    count,
    "recorded turns matched across",
    roster.ids.length,
    "official scripts. Duplicate and stale turn tests passed.",
  );
} finally {
  db.close();
  await mf.dispose();
}
