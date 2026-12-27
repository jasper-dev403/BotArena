import { DatabaseSync } from "node:sqlite";
import { current, listEntries } from "../server/league.mjs";
import { replay } from "../server/store.mjs";
import { submitted } from "./roundrobin.mjs";
import { guest } from "./guest.mjs";
import { snake } from "./snake.mjs";
import { runMatch } from "../src/games/snake/match.ts";

// Read a consistent snapshot before executing any user code.
function sample(filter) {
  const db = new DatabaseSync("work/league.sqlite", { readOnly: true });
  try {
    db.exec("BEGIN");
    const board = current(db, snake);
    if (!board || board.version !== snake.version)
      throw Error("Requires a current Snake leaderboard.");
    const all = listEntries(db, snake);
    const held = all.filter((e) => e.quarantined && e.status === "pending");
    if (held.length)
      console.log(
        "Skipping",
        held.length,
        "imported scripts. Use isolated review in Admin.",
      );
    const entries = all.filter(
      (e) =>
        !e.quarantined &&
        ["pending", "active"].includes(e.status) &&
        e.name.toLowerCase().includes(filter),
    );
    if (!entries.length) throw Error("No matching active or pending scripts.");
    const bots = entries.map((e) => ({
      ...submitted(db, snake, e.id),
      status: e.status,
    }));
    const views = [];
    for (let seed = 0; seed < Math.min(board.seeds, 3); seed++) {
      // Capture the two real opening views. runMatch treats a thrown decision as a forfeit.
      const capture = (v) => {
        views.push({ label: "seed " + seed, v });
        throw Error("sample");
      };
      runMatch([capture, capture], seed);
    }
    const longest = db
      .prepare(
        "SELECT m.id FROM fixtures f JOIN matches m ON f.match=m.id WHERE f.run=? ORDER BY m.turns DESC,m.seed,m.a,m.b LIMIT 1",
      )
      .get(board.run);
    if (longest) {
      const { frames } = replay(db, snake, longest.id);
      for (const tick of new Set([25, 250, 1000, frames.length - 2])) {
        if (tick <= 0 || tick >= frames.length - 1) continue;
        const { width, height, snakes, food } = frames[tick];
        for (const i of [0, 1])
          views.push({
            label: "match " + longest.id,
            v: {
              width,
              height,
              tick,
              self: snakes[i],
              opponent: snakes[1 - i],
              food,
            },
          });
      }
    }
    return { bots, views };
  } finally {
    db.close();
  }
}
function decide(source, view) {
  const g = guest(source);
  try {
    const start = performance.now();
    let move, error;
    try {
      move = g.choose(view);
    } catch (e) {
      error = e.message;
    }
    return { move, error, ms: performance.now() - start };
  } finally {
    g.close();
  }
}
const { bots, views } = sample(process.argv.slice(2).join(" ").toLowerCase());
console.log(
  views.length,
  "positions per script, twice each in fresh V8 contexts. Timings include script initialization.",
);
for (const bot of bots) {
  const issues = new Set();
  if (bot.version !== snake.version) issues.add("Different rules version");
  if (bot.kind === "standard" && bot.prompt !== snake.prompt)
    console.log(bot.name, "uses the earlier Standard prompt");
  let peak = 0,
    sum = 0;
  for (const [i, { label, v }] of views.entries()) {
    const a = decide(bot.source, v),
      b = decide(bot.source, v);
    peak = Math.max(peak, a.ms, b.ms);
    sum += a.ms + b.ms;
    const where = label + " tick " + v.tick + " seat " + ((i % 2) + 1);
    if (a.error || b.error) issues.add(where + " " + (a.error ?? b.error));
    if (a.move !== b.move || a.error !== b.error)
      issues.add(where + " inconsistent repeat");
  }
  console.log(
    bot.name,
    bot.status,
    (sum / (2 * views.length)).toFixed(2) + " ms/decision",
    peak.toFixed(2) + " peak ms",
    issues.size ? "REVIEW" : "OK",
  );
  for (const issue of issues) console.log("  ", issue);
  if (issues.size) process.exitCode = 1;
}
