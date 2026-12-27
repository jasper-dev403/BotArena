import { threadMs, attemptStatus } from "../scripts/decision-budget.mjs";
import { status } from "../server/jobs.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { guest } from "../scripts/guest.mjs";
import { snake } from "../scripts/snake.mjs";
import { openStore, saveOfficial } from "../server/store.mjs";
import { runJob } from "../scripts/jobs.mjs";
import { publish } from "../scripts/league.mjs";
import { control } from "../server/jobs.mjs";
import { current, board } from "../server/league.mjs";

test("single and parallel V8 runs publish the same official standings", async (t) => {
  const db = openStore(":memory:");
  t.after(() => db.close());
  publish(db, snake, { action: "initialize", revision: 0 });
  const { ids } = saveOfficial(db, snake, {
    name: "Verification test",
    outputs: [1, 2, 3].map((slot) => ({ slot, source: snake.template })),
  });
  assert.equal(
    db.prepare("SELECT text FROM prompts WHERE entry=?").get(ids[0]).text,
    snake.prompt,
  );
  const run = async (action, width) =>
    runJob(
      db,
      snake,
      control(db, snake, {
        action,
        id: ids[0],
        seeds: 3,
        revision: current(db, snake).revision,
      }),
      width,
    );
  const added = await run("rankModel", 1);
  assert.equal(added.played, 90, added.error);
  const before = board(db, snake, true);
  assert.equal(status(db, snake).width, 1);
  assert.ok(status(db, snake).elapsedMs >= 0);
  assert.equal(before.models.length, 1);
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM telemetry WHERE json_extract(metrics, '$.engine') = 'v8'",
      )
      .get().n,
    126,
  );
  const rebuilt = await run("rebuild", 3);
  assert.equal(rebuilt.played, 126, rebuilt.error);
  assert.deepEqual(board(db, snake, true).standings, before.standings);
});

function decide(t, source) {
  const bot = guest(source);
  t.after(() => bot.close());
  return bot;
}
test("prompt describes the active engine", () => {
  assert.match(snake.prompt, /500 ms/);
  assert.match(snake.prompt, /V8/);
  assert.doesNotMatch(snake.prompt, /QuickJS|work unit|interrupt checks/i);
});
test("syntax and invalid moves are rejected", (t) => {
  assert.throws(
    () => decide(t, 'function decide(){return "no"}').choose({}),
    /Invalid direction/,
  );
  assert.throws(() => decide(t, "function decide(").choose({}), /Script error/);
});
test("clock, randomness and host objects are absent", (t) => {
  const g = decide(
    t,
    'function decide(){return [typeof process,typeof Date,typeof Math.random,typeof require,typeof WebAssembly].every(x=>x==="undefined")?"up":"down"}',
  );
  assert.equal(g.choose({}), "up");
});
test("a tick-dependent game replays identically and uses a fresh context", () => {
  const a = {
    source:
      'function decide({tick}){return tick<20?["up","right","down","left"][tick%4]:"up"}',
  };
  const first = snake.play([a, a], 0);
  assert.ok(first.frames.length > 20);
  assert.deepEqual(first, snake.play([a, a], 0));
});
test("opening timeouts score losses and cannot stop official admission", async (t) => {
  const db = openStore(":memory:");
  t.after(() => db.close());
  publish(db, snake, { action: "initialize", revision: 0 });
  const { ids } = saveOfficial(db, snake, {
    name: "Watchdog",
    outputs: [1, 2, 3].map((slot) => ({
      slot,
      source:
        slot === 1
          ? 'function decide(v){if(!v.tick&&v.food[0][0]===12&&v.self[0][0]===5)while(true){};return "up"}'
          : snake.template,
    })),
  });
  const token = control(db, snake, {
    action: "rankModel",
    id: ids[0],
    revision: current(db, snake).revision,
  });
  const result = await runJob(db, snake, token, 2);
  assert.equal(result.played, 90, result.error);
  const after = board(db, snake);
  const bot = after.standings.find((b) => b.id === "script-" + ids[0]);
  assert.equal(bot.forfeits, 6);
  const timed = board(db, snake, true).profile.bots.find(
    (b) => b.id === bot.id,
  );
  assert.equal(timed.retries, 6);
  assert.equal(timed.timeouts, 6);
  assert.ok(timed.cpuMax >= 500);
  const losses = after.matches.filter((m) => m.a === bot.id && m.seed === 0);
  assert.equal(losses.length, 6);
  assert.ok(losses.every((m) => m.outcome === "player2" && m.turns === 0));
});
test("a descheduled thread does not use its 500 ms CPU allowance", () => {
  const start = threadMs();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 550);
  const delta = threadMs() - start;
  assert.ok(delta >= 0 && delta < 500);
  assert.equal(attemptStatus(delta, false), "ok");
  assert.equal(attemptStatus(delta, true), "stalled");
  assert.equal(attemptStatus(500, false), "timeout");
  assert.equal(attemptStatus(500, true), "timeout");
});

test("repeated positions respect comparison boundaries and board changes", (t) => {
  const g = decide(
    t,
    'function decide(view){const tick=view.tick;return tick>=1900?"right":tick>=1850?"left":view.self[0][0]===2?"up":"down"}',
  );
  const view = (tick, x = 2) => ({
    width: 27,
    height: 17,
    food: [],
    self: [[x, 0]],
    opponent: [[3, 3]],
    tick,
  });
  assert.deepEqual(
    [0, 1, 1849, 1850, 1899, 1900, 1901].map((i) => g.choose(view(i))),
    ["up", "up", "up", "left", "left", "right", "right"],
  );
  assert.equal(g.stats.cached, 3);
  assert.equal(g.choose(view(8, 4)), "down");
});
test("opaque tick access and arithmetic fall back to real decisions", (t) => {
  for (const body of [
    "return v.tick%2",
    "const state=v;return state.tick%2",
    "return v['tick']%2",
    "return v['ti' + 'ck']%2",
    "const key='ti'+'ck';return v[key]%2",
    "const read=x=>x['ti'+'ck'];return read(v)%2",
    "const copy={...v};return copy.tick%2",
    "return Reflect.get(v,'ti'+'ck')%2",
    "return v?.['ti'+'ck']%2",
    "const t=v.tick;return t>=0 && v['ti'+'ck']%2",
    "return arguments[0].tick%2",
    "const {tick}=v;return tick%2",
    "const tick=v.tick;return tick%2",
    "return input.tick%2",
  ]) {
    const g = decide(
      t,
      "function decide(v){" +
        body.replace("return ", "return (") +
        " )?'up':'down'}",
    );
    for (const i of [1, 2, 3, 4])
      assert.equal(g.choose({ tick: i }), i % 2 ? "up" : "down");
    assert.equal(g.stats.cached, 0);
  }
});

import { humanSeat } from "../server/human.mjs";
test("local human practice keeps private moves in order and reads only active opponents", async (t) => {
  const db = openStore(":memory:"),
    seat = humanSeat();
  t.after(() => {
    seat.close();
    db.close();
  });
  const { ids } = saveOfficial(db, snake, {
    name: "Private practice",
    outputs: [1, 2, 3].map((slot) => ({ slot, source: snake.template })),
  });
  const data = {
      session: "a".repeat(32),
      seed: 8,
      tick: 0,
      id: ids[0],
      direction: "up",
    },
    active = [{ id: data.id }];
  await assert.rejects(seat.move(db, [], data));
  await assert.rejects(seat.move(db, active, { ...data, direction: "bad" }));
  const frame = await seat.move(db, active, data);
  assert.equal(frame.tick, 1);
  assert.deepEqual(frame.snakes[0][0], [5, 7]);
  assert.ok(!("source" in frame));
  await assert.rejects(seat.move(db, active, { ...data, tick: 2 }));
  assert.equal((await seat.move(db, active, { ...data, tick: 1 })).tick, 2);
  assert.equal(current(db, snake), undefined);
});
