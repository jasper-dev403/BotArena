import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { current, fixtures, summarize } from "../server/league.mjs";
import { replay } from "../server/store.mjs";
import { snake, database } from "./selected.mjs";
import { fastMatch } from "./jobs.mjs";

const db = new DatabaseSync(database, { readOnly: true });
try {
  const league = current(db, snake);
  if (
    !league ||
    (process.argv.includes("--rerun") && league.version !== snake.version)
  )
    throw Error(
      "Rebuild the Snake board in Admin → Settings before rerunning under new rules.",
    );
  const bots = JSON.parse(league.roster);
  const roster = new Map(
    bots.map((bot) => {
      const native = snake.builtins.find((b) => b.id === bot.id);
      if (
        native &&
        native.source.replaceAll("\r", "") !== bot.source.replaceAll("\r", "")
      )
        throw Error("Baseline code has changed.");
      return [bot.id, native ?? bot];
    }),
  );
  const matches = fixtures(db, league.run);
  const expected = new Set();
  for (let seed = 0; seed < league.seeds; seed++)
    for (const a of roster.keys())
      for (const b of roster.keys())
        if (a !== b) expected.add([seed, a, b].join("/"));
  const stats = (rows) =>
    rows.map(({ id, wins, losses, draws, points, forfeits }) => ({
      id,
      wins,
      losses,
      draws,
      points,
      forfeits,
    }));
  if (
    !isDeepStrictEqual(
      stats(summarize(bots, matches)),
      stats(JSON.parse(league.standings)),
    )
  )
    throw Error("Standings disagree with results.");
  let different = 0;
  const rerun = process.argv.includes("--rerun");
  const ids = new Set(process.argv.slice(3).map(Number));
  if (
    process.argv.length > 2 &&
    (process.argv[2] !== "--rerun" ||
      [...ids].some((id) => !matches.some((m) => m.id === id)))
  )
    throw Error("Use --rerun optionally followed by active match IDs.");
  let checked = 0;
  for (const m of matches) {
    if (
      league.version === "snake-v8-3" &&
      JSON.parse(m.metrics)?.budget !== "thread-cpu-1"
    )
      throw Error("Missing CPU budget in match " + m.id);
    if (JSON.parse(m.metrics)?.engine !== "v8")
      throw Error("Unexpected runtime in match " + m.id);
    if (!expected.delete([m.seed, m.a, m.b].join("/")))
      throw Error("Unexpected fixture " + m.id);
    const saved = replay(db, snake, m.id);
    const end = saved.frames.at(-1);
    if (
      end.tick !== m.turns ||
      end.reason !== m.reason ||
      end.outcome !== m.outcome ||
      saved.frames.some((frame, i) => frame.tick !== i)
    )
      throw Error("Replay mismatch " + m.id);
    if (rerun && (!ids.size || ids.has(m.id))) {
      checked++;
      const pair = [roster.get(m.a), roster.get(m.b)];
      const result = await fastMatch(pair, m.seed);
      const fresh = JSON.parse(JSON.stringify(result.frames));
      const first = fresh.findIndex(
        (frame, i) => !isDeepStrictEqual(frame, saved.frames[i]),
      );
      if (
        first !== -1 ||
        fresh.length !== saved.frames.length ||
        !isDeepStrictEqual(result.failures, saved.failures)
      ) {
        different++;
        const last = fresh.at(-1);
        console.error("Replay diverged at match", m.id, {
          firstDifferentFrame: first < 0 ? null : first,
          saved: [end.tick, end.outcome, end.reason, ...saved.failures],
          fresh: [last.tick, last.outcome, last.reason, ...result.failures],
        });
      }
      if (ids.size || checked % 10 === 0)
        console.log(
          "Checked",
          checked,
          "through match",
          m.id,
          "max decision ms",
          Math.max(...result.metrics.seats.map((s) => s.max)).toFixed(2),
        );
    }
  }
  if (expected.size) throw Error("Missing games: " + expected.size);
  if (current(db, snake).revision !== league.revision)
    throw Error("Board changed during check. Try again.");
  console.log(
    "Checked",
    matches.length,
    "fixtures, replay outcomes and standings.",
  );
  if (rerun)
    console.log(
      "Fresh simulations with different frames or failures:",
      different,
    );
  if (different) process.exitCode = 1;
} finally {
  db.close();
}
