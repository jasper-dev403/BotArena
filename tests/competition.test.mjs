import test from "node:test";
import assert from "node:assert/strict";
import {
  openStore,
  saveScript,
  overview,
  report,
  replay,
} from "../server/store.mjs";
import { snake } from "../scripts/snake.mjs";
import { tournament, practice } from "../scripts/roundrobin.mjs";
import { guest } from "../scripts/guest.mjs";

function database(t) {
  const db = openStore(":memory:");
  t.after(() => db.close());
  return db;
}
const entry = {
  name: "Starter",
  source: snake.template,
  model: "test",
  generation: "A",
};
test("identical code from separately labeled generations is preserved", (t) => {
  const db = database(t);
  saveScript(db, snake, entry);
  assert.throws(() => saveScript(db, snake, entry), /Already saved/);
  saveScript(db, snake, { ...entry, generation: "B" });
  assert.equal(overview(db, snake).scripts.length, 2);
  assert.equal(overview(db, { ...snake, id: "other" }).scripts.length, 0);
  assert.throws(() =>
    saveScript(db, snake, { ...entry, source: "x".repeat(32769) }),
  );
});
test("round robin archives both seats, exact source, standings and frames", (t) => {
  const db = database(t);
  const id = saveScript(db, snake, entry);
  const { run, matches, rows } = tournament(db, snake, 1, [id]);
  assert.equal(matches, 20);
  assert.equal(
    rows.reduce((n, r) => n + r.points, 0),
    matches,
  );
  assert.ok(rows.every((r) => r.wins + r.draws + r.losses === 8));
  const result = report(db, snake, run);
  assert.deepEqual(result.standings, JSON.parse(JSON.stringify(rows)));
  assert.equal(result.prompt, snake.prompt);
  const match = result.matches.find(
    (m) => m.a === "script-" + id && m.b === "bfs",
  );
  assert.ok(result.matches.some((m) => m.a === match.b && m.b === match.a));
  const record = replay(db, snake, match.id);
  assert.equal(record.players[0].source, entry.source);
  assert.equal(record.frames.at(-1).outcome, match.outcome);
  assert.equal(record.frames.at(-1).tick, match.turns);
  assert.deepEqual(record.failures, [null, null]);
  assert.equal(replay(db, { id: "other" }, match.id), null);
});
test("worker failure leaves no partial leaderboard", (t) => {
  const db = database(t);
  let n = 0;
  assert.throws(
    () =>
      tournament(
        db,
        {
          ...snake,
          play(...args) {
            if (++n === 2) throw Error("stopped");
            return snake.play(...args);
          },
        },
        1,
      ),
    /stopped/,
  );
  assert.deepEqual(overview(db, snake).runs, []);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM matches").get().n, 0);
});
test("guest receives a copy, with no Node or browser globals", () => {
  const view = { self: [[3, 2]] };
  const bot = guest(
    `function decide(v){v.self[0][0]=0;return [typeof require,typeof process,typeof fetch,typeof document,typeof Date,typeof Math.random].every(t=>t==="undefined")?"left":"right"}`,
  );
  try {
    assert.equal(bot.choose(view), "left");
    assert.equal(view.self[0][0], 3);
  } finally {
    bot.close();
  }
});
test("invalid directions and errors cause recorded forfeits", () => {
  for (const [source, error] of [
    ["function decide(){return 'north'}", "Invalid direction"],
    ["bad syntax", "Script error"],
  ]) {
    const { frames, failures } = snake.play([snake.builtins[0], { source }], 0);
    assert.equal(frames.at(-1).outcome, "player1");
    assert.equal(failures[1], error);
  }
});

test("pilot accepts one current standard submission per distinct model", (t) => {
  const db = database(t);
  const a = saveScript(db, snake, { ...entry, kind: "standard" });
  const b = saveScript(db, snake, {
    ...entry,
    kind: "standard",
    generation: "B",
  });
  const c = saveScript(db, snake, {
    ...entry,
    kind: "standard",
    model: "other",
  });
  const d = saveScript(db, snake, {
    ...entry,
    kind: "custom",
    model: "third",
    customPrompt: "Custom test",
  });
  assert.throws(() => tournament(db, snake, 1, [a, b], true), /one standard/);
  assert.throws(() => tournament(db, snake, 1, [a, d], true), /one standard/);
  const { matches } = tournament(db, snake, 1, [a, c], true);
  assert.equal(matches, 30);
  assert.equal(overview(db, snake).runs[0].pilot, 1);
  const match = practice(db, snake, ["script-" + a, "script-" + d], 2);
  assert.equal(match.players[0].prompt, snake.prompt);
  assert.equal(match.players[1].prompt, "Custom test");
  assert.equal(overview(db, snake).runs.length, 1);
});

test("previously submitted controllers remain playable in current practice without changing history", (t) => {
  const db = database(t);
  const old = { ...snake, version: "snake-v1", prompt: "old" };
  const id = saveScript(db, old, { ...entry, kind: "standard" });
  assert.equal(overview(db, snake).scripts[0].version, "snake-v1");
  assert.throws(() => tournament(db, snake, 1, [id], true));
  const result = practice(db, snake, ["script-" + id, "bfs"], 0);
  assert.equal(result.players[0].prompt, "old");
  assert.equal(result.version, snake.version);
  assert.deepEqual(result.failures, [null, null]);
  assert.equal(overview(db, snake).runs.length, 0);
});
test("host performance telemetry cannot change a decision", () => {
  const old = performance.now;
  let time = 0;
  const script = guest(
    'function decide(){let n=0;for(let i=0;i<100000;i++) n+=i;return "up"}',
  );
  try {
    performance.now = () => (time += 1000);
    assert.equal(script.choose({}), "up");
    assert.equal(script.choose({}), "up");
  } finally {
    performance.now = old;
    script.close();
  }
});
test("a repeated timeout after the opening turn loses the match", () => {
  const result = snake.play(
    [
      snake.builtins[0],
      {
        source:
          'function decide({tick}){if(tick===1)while(true){};return "up"}',
      },
    ],
    0,
  );
  assert.deepEqual(result.failures, [null, "Decision timeout"]);
  assert.equal(result.frames.at(-1).tick, 1);
  assert.equal(result.frames.at(-1).outcome, "player1");
});

import { archiveGames, modelRecord } from "../src/results.ts";
test("model comparison excludes siblings, weights scripts equally and filters from the chosen seat", () => {
  const games = [
    { a: "a", b: "b", outcome: "player2", seed: 0 },
    { a: "x", b: "a", outcome: "player1", seed: 0 },
    { a: "a", b: "x", outcome: "draw", seed: 1 },
    { a: "y", b: "b", outcome: "player2", seed: 1 },
  ];
  assert.deepEqual(modelRecord(games, ["a", "b"]), {
    wins: 1,
    draws: 1,
    losses: 1,
    score: 0.625,
  });
  assert.equal(modelRecord(games, ["a", "b"], ["x"]), null);
  assert.deepEqual(modelRecord(games, ["a"], ["x"]), {
    wins: 0,
    draws: 1,
    losses: 1,
    score: 0.25,
  });
  assert.deepEqual(archiveGames(games, "a", "x", "loss", "0", "2"), [games[1]]);
  assert.deepEqual(archiveGames(games, "a", "", "draw", "", ""), [games[2]]);
  assert.deepEqual(archiveGames(games, "a", "", "win", "", ""), []);
});
