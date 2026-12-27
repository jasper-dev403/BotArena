import test from "node:test";
import assert from "node:assert/strict";
import { step } from "../src/games/snake/engine.ts";
import { foodCount, protocol } from "../src/games/snake/protocol.ts";

import {
  runMatch,
  simulate,
  startBoard,
  turnLimit,
} from "../src/games/snake/match.ts";
import { controllers } from "../src/games/snake/controllers.ts";

test("a controller can break a repeated position late in the game", () => {
  const loop = ({ tick }) => ["up", "right", "down", "left"][tick % 4];
  const change = (view) => (view.tick < 1900 ? loop(view) : "up");
  const { frames } = runMatch([change, loop], 0);
  for (const tick of [8, 12, 1900]) {
    assert.deepEqual(frames[tick].snakes, frames[4].snakes);
    assert.deepEqual(frames[tick].food, frames[4].food);
  }
  assert.equal(frames.at(-1).reason, "Wall");
  assert.equal(frames.at(-1).outcome, "player2");
});

function board(
  first = [
    [2, 2],
    [1, 2],
    [0, 2],
  ],
  second = [
    [4, 2],
    [5, 2],
    [6, 2],
  ],
  food = [],
) {
  return {
    width: 7,
    height: 5,
    tick: 0,
    snakes: [first, second],
    food,
    outcome: "playing",
  };
}

test("moves both snakes once, deterministically, without changing the input", () => {
  const start = board();
  const next = step(start, ["up", "down"]);
  assert.deepEqual(start, board());
  assert.deepEqual(next, step(start, ["up", "down"]));
  assert.equal(next.tick, 1);
  assert.equal(next.outcome, "playing");
  assert.deepEqual(next.snakes, [
    [
      [2, 1],
      [2, 2],
      [1, 2],
    ],
    [
      [4, 3],
      [4, 2],
      [5, 2],
    ],
  ]);
});

test("a reversal continues straight even after a turn", () => {
  const turned = step(board(), ["up", "down"]);
  assert.deepEqual(step(turned, ["down", "up"]), step(turned, ["up", "down"]));
});

test("longer snake wins a contested apple on simultaneous death", () => {
  const start = board(
    undefined,
    [
      [4, 2],
      [5, 2],
    ],
    [[3, 2]],
  );
  const result = step(start, ["right", "left"]);
  assert.equal(result.outcome, "player1");
  assert.deepEqual(result.food, []);
  assert.throws(() => step(result, ["up", "down"]), /finished/);
});

test("swapping heads with unequal lengths favors the longer snake", () => {
  const start = board(undefined, [
    [3, 2],
    [4, 2],
  ]);
  assert.equal(step(start, ["right", "left"]).outcome, "player1");
});

test("a snake can follow a vacating tail", () => {
  const start = board(undefined, [
    [5, 2],
    [4, 2],
    [3, 2],
  ]);
  assert.equal(step(start, ["right", "right"]).outcome, "playing");
});

test("growth keeps the tail occupied regardless of player order", () => {
  const follower = [
    [2, 2],
    [1, 2],
  ];
  const leader = [
    [5, 2],
    [4, 2],
    [3, 2],
  ];
  const food = [
    [6, 2],
    [0, 0],
  ];
  const next = step(board(follower, leader, food), ["right", "right"]);
  assert.equal(next.outcome, "player2");
  assert.deepEqual(next.snakes[1], [[6, 2], ...leader]);
  assert.deepEqual(next.food, [[0, 0]]);
  const swapped = step(board(leader, follower, food), ["right", "right"]);
  assert.equal(swapped.outcome, "player1");
  assert.deepEqual(swapped.snakes, [next.snakes[1], next.snakes[0]]);
});

test("entering your own tail is legal but hitting a retained segment loses", () => {
  const loop = [
    [2, 2],
    [2, 1],
    [1, 1],
    [1, 2],
  ];
  assert.equal(step(board(loop), ["left", "up"]).outcome, "playing");
  assert.equal(
    step(board([...loop, [0, 2]]), ["left", "up"]).outcome,
    "player2",
  );
});

test("one wall crash loses and two simultaneous wall crashes draw", () => {
  const start = board(
    [
      [0, 0],
      [1, 0],
    ],
    [
      [6, 4],
      [5, 4],
    ],
  );
  assert.equal(step(start, ["left", "up"]).outcome, "player2");
  assert.equal(step(start, ["up", "down"]).outcome, "draw");
});

test("simultaneous wall crashes favor either longer player", () => {
  const short = [
      [0, 0],
      [1, 0],
    ],
    long = [
      [6, 4],
      [5, 4],
      [4, 4],
    ];
  assert.equal(step(board(short, long), ["left", "right"]).outcome, "player2");
  assert.equal(step(board(long, short), ["right", "left"]).outcome, "player1");
  assert.equal(step(board(short, long), ["down", "right"]).outcome, "player1");
});

test("equal head-on lengths draw", () => {
  assert.equal(step(board(), ["right", "left"]).outcome, "draw");
});

test("eating keeps the entire body and leaves untouched apples in place", () => {
  const before = board(undefined, undefined, [
    [2, 1],
    [0, 0],
  ]);
  const after = step(before, ["up", "down"]);
  assert.deepEqual(after.snakes[0], [[2, 1], ...before.snakes[0]]);
  assert.equal(after.snakes[1].length, 3);
  assert.deepEqual(after.food, [[0, 0]]);
});

test("two different apples can be eaten in one turn", () => {
  const after = step(
    board(undefined, undefined, [
      [2, 1],
      [4, 3],
    ]),
    ["up", "down"],
  );
  assert.deepEqual(
    after.snakes.map((s) => s.length),
    [4, 4],
  );
  assert.deepEqual(after.food, []);
});

test("a live match replaces eaten food only on empty squares", () => {
  const { state, advance } = startBoard(91);
  const next = advance(
    {
      ...state,
      food: [
        [5, 7],
        [21, 9],
      ],
    },
    ["up", "down"],
  );
  assert.equal(next.outcome, "playing");
  assert.equal(next.food.length, Math.min(foodCount, 27 * 17 - 8));
  const cells = [...next.snakes.flat(), ...next.food];
  assert.equal(new Set(cells.map(String)).size, cells.length);
});

test("a crashing snake still blocks the opponent with its retained body", () => {
  const before = board(
    [
      [1, 1],
      [1, 2],
    ],
    [
      [0, 0],
      [1, 0],
      [2, 0],
    ],
  );
  const after = step(before, ["up", "up"]);
  assert.equal(after.reason, "Double crash");
  assert.equal(after.outcome, "player2");
});

test("a shorter survivor wins even if the longer snake hits a wall", () => {
  const before = board(
    [
      [0, 2],
      [1, 2],
      [2, 2],
      [3, 2],
    ],
    [
      [5, 2],
      [6, 2],
    ],
  );
  const after = step(before, ["left", "up"]);
  assert.equal(after.reason, "Wall");
  assert.equal(after.outcome, "player2");
});

test("equal snakes swapping heads collide with each other's bodies", () => {
  const after = step(
    board(
      [
        [2, 2],
        [1, 2],
      ],
      [
        [3, 2],
        [4, 2],
      ],
    ),
    ["right", "left"],
  );
  assert.equal(after.reason, "Double crash");
  assert.equal(after.outcome, "draw");
});

test("a last-turn crash takes precedence over a lead in length", () => {
  const before = board(
    [
      [0, 2],
      [1, 2],
      [2, 2],
    ],
    [
      [5, 2],
      [6, 2],
    ],
  );
  const after = startBoard(0).advance({ ...before, tick: turnLimit - 1 }, [
    "left",
    "up",
  ]);
  assert.equal(after.reason, "Wall");
  assert.equal(after.outcome, "player2");
});

test("an apple eaten on the final turn counts in the tiebreak", () => {
  const before = board(undefined, undefined, [[4, 3]]);
  const after = startBoard(0).advance({ ...before, tick: turnLimit - 1 }, [
    "up",
    "down",
  ]);
  assert.equal(after.reason, "Turn limit");
  assert.equal(after.outcome, "player2");
  assert.deepEqual(after.food, []);
});

test("both decisions see the same board before either move is applied", () => {
  const observations = [];
  const observe = (view) => {
    if (!view.tick) observations.push(view);
    return "up";
  };
  runMatch([observe, observe], 12);
  const [a, b] = observations;
  assert.deepEqual(a.self, b.opponent);
  assert.deepEqual(b.self, a.opponent);
  assert.deepEqual(a.food, b.food);
});

test("one or both decision failures end the game before movement", () => {
  const fail = () => {
    throw Error("test failure");
  };
  for (const [pair, reason, outcome] of [
    [[fail, () => "up"], "Player 1 forfeit", "player2"],
    [[() => "down", fail], "Player 2 forfeit", "player1"],
    [[fail, fail], "Both forfeited", "draw"],
  ]) {
    const { frames } = runMatch(pair, 3);
    assert.equal(frames.length, 1);
    assert.equal(frames[0].tick, 0);
    assert.equal(frames[0].reason, reason);
    assert.equal(frames[0].outcome, outcome);
  }
});

test("seed reproduces all frames even with a random bot", () => {
  assert.deepEqual(simulate([3, 1], 0), simulate([3, 1], 0));
  assert.notDeepEqual(simulate([3, 1], 1)[0].food, simulate([3, 1], 0)[0].food);
  for (const seed of [-1, 1.1, NaN, 2 ** 32])
    assert.throws(() => simulate([0, 1], seed), RangeError);
});

test("turn limit scores by length when neither snake crashes", () => {
  const loop = ({ tick }) => ["up", "left", "down", "right"][tick % 4];
  const end = runMatch([loop, loop], 0).frames.at(-1);
  assert.equal(turnLimit, 2000);
  assert.equal(runMatch([loop, loop], 1).frames.at(-1).outcome, "draw");
  assert.equal(end.tick, turnLimit);
  assert.equal(end.reason, "Turn limit");
  assert.ok(end.snakes[1].length > end.snakes[0].length);
  assert.equal(end.outcome, "player2");
});

test("all ordered matchups terminate, with legal live boards and food", () => {
  for (const a of controllers.keys())
    for (const b of controllers.keys()) {
      if (a === b) continue;
      const frames = simulate([a, b], 10);
      assert.ok(frames.length <= turnLimit + 1);
      assert.notEqual(frames.at(-1).outcome, "playing");
      for (const [i, state] of frames.entries()) {
        assert.equal(state.tick, i);
        if (i === frames.length - 1) break;
        assert.equal(state.outcome, "playing");
        assert.equal(
          state.food.length,
          Math.min(
            foodCount,
            state.width * state.height - state.snakes.flat().length,
          ),
        );
        const occupied = new Set();
        for (const [x, y] of [...state.snakes.flat(), ...state.food]) {
          assert.ok(x >= 0 && y >= 0 && x < state.width && y < state.height);
          const index = y * state.width + x;
          assert.ok(!occupied.has(index));
          occupied.add(index);
        }
      }
    }
});

test("the prompt example and opening position match the league food setting", () => {
  const sample = JSON.parse(
    protocol.prompt.split("\n").find((line) => line.startsWith('{"width"')),
  );
  assert.equal(sample.food.length, foodCount);
  assert.equal(simulate([0, 1], 10)[0].food.length, foodCount);
  const cells = [...sample.self, ...sample.opponent, ...sample.food];
  assert.equal(new Set(cells.map(String)).size, cells.length);
});

test("BFS routes around a barrier that tempts Greedy into a dead end", () => {
  const view = {
    width: 6,
    height: 5,
    self: [
      [1, 2],
      [0, 2],
      [0, 3],
    ],
    opponent: [
      [2, 1],
      [3, 1],
      [3, 2],
      [3, 3],
      [2, 3],
      [2, 4],
    ],
    food: [[4, 2]],
  };
  const move = (name) =>
    controllers.find((c) => c.name === name).choose(view, () => 0);
  assert.equal(move("Greedy"), "right");
  assert.equal(move("BFS"), "up");
  assert.equal(move("Flood"), "up");
});

import { humanMatch } from "../src/games/snake/match.ts";
test("live human moves reproduce every recorded frame including random choices", () => {
  for (const bot of controllers)
    for (const seed of [0, 10, 4294967295]) {
      const inputs = [];
      const game = runMatch(
        [
          (view, rng) => {
            const d = controllers[2].choose(view, rng);
            inputs.push(d);
            return d;
          },
          bot.choose,
        ],
        seed,
      );
      const live = humanMatch(seed, bot.choose);
      assert.deepEqual(live.initial, game.frames[0]);
      inputs.forEach((d, i) =>
        assert.deepEqual(live.move(d), game.frames[i + 1]),
      );
      assert.deepEqual(live.move("up"), game.frames.at(-1));
    }
});
