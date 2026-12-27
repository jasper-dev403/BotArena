import test from "node:test";
import assert from "node:assert/strict";
import { ratedBoard } from "./ratings.mjs";

const rows = (...ids) => ids.map((id) => ({ id }));
const match = (a, b, outcome, seed = 1) => ({ a, b, outcome, seed });
const elo = (rows) => rows.map((row) => row.elo);

test("a win against an equal opponent moves the two ratings symmetrically", () => {
  const { standings } = ratedBoard(
    rows("a", "b"),
    [],
    [match("a", "b", "player1")],
  );
  assert.deepEqual(elo(standings), [1400, 1000]);
});

test("a split across both seats is neutral within a seed", () => {
  const games = [match("a", "b", "player1"), match("b", "a", "player1")];
  assert.deepEqual(
    elo(ratedBoard(rows("a", "b"), [], games).standings),
    [1200, 1200],
  );
});

test("seed and match order in storage do not affect Elo", () => {
  const games = [
    match("a", "b", "player2", 10),
    match("b", "c", "draw", 2),
    match("a", "c", "player1", 2),
  ];
  const rank = (games) => ratedBoard(rows("a", "b", "c"), [], games).standings;
  const result = rank(games);
  assert.deepEqual(result, rank([...games].reverse()));
  assert.equal(elo(result).sort((a, b) => a - b)[1], 1200);
});

test("games between sibling scripts affect bot ratings but leave model Elo unchanged", () => {
  const models = [{ scripts: rows("a", "b") }, { scripts: rows("c") }];
  const rank = (games) => ratedBoard(rows("a", "b", "c"), models, games);
  const games = [match("a", "c", "draw"), match("b", "c", "draw")];
  const before = rank(games),
    after = rank([...games, match("a", "b", "player1")]);
  assert.deepEqual(elo(after.models), [1200, 1200]);
  assert.deepEqual(after.models, before.models);
  assert.notDeepEqual(after.standings, before.standings);
});
