import { createHash } from "node:crypto";
import { controllers } from "../src/games/snake/controllers.ts";
import { startBoard, runMatch } from "../src/games/snake/match.ts";
import { directions } from "../screening/decision.ts";
import { createSeat } from "./community-seat.mjs";
import { listEntries } from "./league.mjs";
import { communityBoard, seedCount, key, rules } from "./community-board.mjs";

function roster(db, game, id) {
  if (game.id !== "snake" || !Number.isSafeInteger(id))
    throw Error("Unknown candidate.");
  if (
    db
      .prepare("SELECT 1 FROM jobs WHERE game=? AND state='running'")
      .get(game.id)
  )
    throw Error("Wait for ranked games to finish.");
  const entries = listEntries(db, game);
  communityBoard(db, game, entries);
  const candidate = entries.find((e) => e.id === id && e.status === "pending");
  if (!candidate) throw Error("Refresh the review queue.");
  const members = entries.filter((e) => e.status === "community");
  const names = new Set(controllers.map((c) => c.name.toLowerCase())),
    digests = new Set();
  return [candidate, ...members].map((e) => {
    if (!e.quarantined || e.official || e.slot || e.version !== game.version)
      throw Error("Only current imported community bots are eligible.");
    const { source, digest } = db
      .prepare("SELECT source,digest FROM entries WHERE id=?")
      .get(e.id);
    if (
      createHash("sha256").update(source).digest("hex") !== digest ||
      digests.has(digest)
    )
      throw Error("Duplicate or changed community script.");
    if (names.has(e.name.toLowerCase()))
      throw Error("Choose unique community names before ranking.");
    names.add(e.name.toLowerCase());
    digests.add(digest);
    return { id: key(e.id), name: e.name, source, digest };
  });
}

async function play(pair, seats, seed, signal) {
  const board = startBoard(seed);
  let state = board.state,
    moves = "";
  while (state.outcome === "playing") {
    signal.throwIfAborted();
    const { width, height, tick, food, snakes } = state;
    const dirs = await Promise.all(
      pair.map((p, i) => {
        const view = {
          width,
          height,
          tick,
          self: snakes[i],
          opponent: snakes[1 - i],
          food,
        };
        return p.choose
          ? p.choose(view, board.choices[i])
          : seats.get(p.id).choose(view);
      }),
    );
    moves += directions.indexOf(dirs[0]) + "" + directions.indexOf(dirs[1]);
    state = board.advance(state, dirs);
  }
  return { a: pair[0].id, b: pair[1].id, seed, moves, outcome: state.outcome };
}

export function verifyCommunityGame(game) {
  const { moves, seed, outcome } = game;
  if (!/^[0-3]+$/.test(moves)) throw Error("Invalid move history.");
  const players = [0, 1].map(
    (i) => (view) => directions[Number(moves[2 * view.tick + i])],
  );
  const end = runMatch(players, seed).frames.at(-1);
  if (end.tick * 2 !== moves.length || end.outcome !== outcome)
    throw Error("Replay mismatch.");
}

export async function rankCommunity(db, game, id, signal, progress = () => {}) {
  const initial = roster(db, game, id);
  const [candidate, ...members] = initial;
  const opponents = [...controllers, ...members];
  const total = opponents.length * seedCount * 2;
  const games = [];
  progress(0, total);
  for (const rival of opponents) {
    // Repeat with fresh processes, then verify the entire directional trace.
    for (let pass = 0; pass < 2; pass++) {
      const seats = new Map();
      try {
        for (const p of [candidate, rival])
          if (!p.choose) seats.set(p.id, createSeat(p.source, signal));
        let index = games.length - (pass ? 2 * seedCount : 0);
        for (let seed = 0; seed < seedCount; seed++)
          for (const pair of [
            [candidate, rival],
            [rival, candidate],
          ]) {
            const result = await play(pair, seats, seed, signal);
            if (!pass) games.push(result);
            else {
              const first = games[index++];
              if (
                first.moves !== result.moves ||
                first.outcome !== result.outcome
              )
                throw Error("Repeat differed. No results saved.");
              verifyCommunityGame(first);
              progress(index, total);
            }
          }
      } finally {
        for (const seat of seats.values()) seat.close();
      }
    }
  }
  signal.throwIfAborted();
  db.exec("BEGIN IMMEDIATE");
  try {
    if (JSON.stringify(roster(db, game, id)) !== JSON.stringify(initial))
      throw Error("Community roster changed. Please retry.");
    const insert = db.prepare(
      "INSERT INTO community_games(game,rules,seed,a,b,outcome,moves) VALUES(?,?,?,?,?,?,?)",
    );
    for (const m of games)
      insert.run(game.id, rules(game), m.seed, m.a, m.b, m.outcome, m.moves);
    db.prepare(
      "INSERT OR REPLACE INTO reviews(entry,status,official) VALUES(?,'community',0)",
    ).run(id);
    communityBoard(db, game, listEntries(db, game));
    db.exec("COMMIT");
    return { played: games.length };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function removeCommunity(db, game, id) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const target = listEntries(db, game).find(
      (e) => e.id === id && e.status === "community" && e.quarantined,
    );
    if (!target) throw Error("Refresh the community table.");
    db.prepare("DELETE FROM community_games WHERE game=? AND (a=? OR b=?)").run(
      game.id,
      key(id),
      key(id),
    );
    db.prepare(
      "UPDATE reviews SET status='rejected',updated=CURRENT_TIMESTAMP WHERE entry=?",
    ).run(id);
    communityBoard(db, game, listEntries(db, game));
    db.exec("COMMIT");
    return { played: 0 };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
