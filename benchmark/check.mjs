import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ratedBoard } from "./ratings.mjs";
const { standings, models, seeds, matches } = JSON.parse(
  readFileSync(new URL("../data/board.json", import.meta.url), "utf8"),
);
const bots = new Map(
  standings.map((s) => [s.id, { wins: 0, losses: 0, draws: 0, points: 0 }]),
);
const groups = new Map(),
  seen = new Set(),
  ids = new Set();
assert.equal(bots.size, standings.length);
for (const m of models)
  for (const script of m.scripts) {
    assert.ok(bots.has(script.id) && !groups.has(script.id));
    groups.set(script.id, m);
  }
for (const m of matches) {
  const { a, b, seed, outcome, id } = m;
  assert.ok(a !== b && bots.has(a) && bots.has(b));
  assert.ok(Number.isInteger(seed) && seed >= 0 && seed < seeds);
  const key = JSON.stringify([seed, a, b]);
  assert.ok(!seen.has(key) && !ids.has(id), "Duplicate game " + id);
  seen.add(key);
  ids.add(id);
  assert.ok(["draw", "player1", "player2"].includes(outcome));
  for (const [player, win] of [
    [a, "player1"],
    [b, "player2"],
  ]) {
    const row = bots.get(player);
    row[outcome === "draw" ? "draws" : outcome === win ? "wins" : "losses"]++;
    row.points += outcome === "draw" ? 0.5 : Number(outcome === win);
  }
}
assert.equal(matches.length, seeds * bots.size * (bots.size - 1));
for (const row of standings)
  for (const [key, n] of Object.entries(bots.get(row.id)))
    assert.equal(row[key], n, row.id + " " + key);
for (const model of models) {
  let total = 0;
  for (const s of model.scripts) {
    let points = 0,
      n = 0;
    for (const m of matches) {
      if (m.a !== s.id && m.b !== s.id) continue;
      if (groups.get(m.a) === groups.get(m.b)) continue;
      n++;
      points +=
        m.outcome === "draw"
          ? 0.5
          : Number(m.outcome === (m.a === s.id ? "player1" : "player2"));
    }
    assert.equal(n, s.games);
    assert.equal(points / n, s.score);
    total += points / n;
  }
  assert.equal(total / model.scripts.length, model.mean);
}
assert.deepEqual(ratedBoard(standings, models, matches), { standings, models });
console.log(
  "Verified",
  matches.length,
  "games,",
  bots.size,
  "bots and",
  models.length,
  "model scores.",
);
