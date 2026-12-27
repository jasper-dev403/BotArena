import test from "node:test";
import assert from "node:assert/strict";
import { step } from "./engine.ts";

function board(first, second, food = []) {
  return {
    width: 7,
    height: 5,
    tick: 17,
    snakes: [first, second],
    food,
    outcome: "playing",
  };
}
const left = [
  [2, 2],
  [1, 2],
  [0, 2],
];
const right = [
  [4, 2],
  [5, 2],
  [6, 2],
];
const inward = ["right", "left"];

test("equal snakes arriving at the same apple both grow and draw", () => {
  const before = board(left, right, [
    [3, 2],
    [3, 4],
  ]);
  const original = structuredClone(before);
  const next = step(before, inward);
  assert.equal(next.reason, "Head-on");
  assert.equal(next.outcome, "draw");
  assert.deepEqual(
    next.snakes.map((s) => s.length),
    [4, 4],
  );
  assert.deepEqual(next.food, [[3, 4]]);
  assert.equal(next.tick, 18);
  assert.deepEqual(before, original);
});

test("the longer snake wins simultaneous wall crashes in either seat", () => {
  const a = [
      [0, 2],
      [1, 2],
      [2, 2],
    ],
    b = [
      [6, 2],
      [5, 2],
    ];
  for (const swap of [false, true]) {
    const next = swap
      ? step(board(b, a), inward)
      : step(board(a, b), ["left", "right"]);
    assert.equal(next.reason, "Double crash");
    assert.equal(next.outcome, swap ? "player2" : "player1");
  }
});

test("a tail vacates its square unless that snake eats this turn", () => {
  const a = [
      [1, 2],
      [0, 2],
    ],
    b = [
      [4, 2],
      [3, 2],
      [2, 2],
    ];
  const moves = ["right", "right"];
  assert.equal(step(board(a, b), moves).outcome, "playing");
  const blocked = step(board(a, b, [[5, 2]]), moves);
  assert.equal(blocked.reason, "Body");
  assert.equal(blocked.outcome, "player2");
});

test("reversal requests keep the current heading", () => {
  assert.deepEqual(
    step(board(left, right), ["left", "up"]),
    step(board(left, right), ["right", "up"]),
  );
});

test("a finished game cannot advance again", () => {
  assert.throws(
    () => step(step(board(left, right), inward), inward),
    /finished match/,
  );
});
