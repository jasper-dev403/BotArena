import { quarantined } from "../server/league.mjs";
import { gzipSync } from "node:zlib";

export function submitted(db, game, id) {
  if (quarantined(db, id))
    throw Error("Imported submissions are restricted to isolated review.");
  const row = db
    .prepare(
      "SELECT entries.*,prompts.kind,prompts.text AS prompt FROM entries LEFT JOIN prompts ON entry=id WHERE id=? AND game=?",
    )
    .get(id, game.id);
  if (!row) throw new Error("Unknown controller");
  return { ...row, id: "script-" + id, name: row.name + " #" + id };
}

export function practice(db, game, ids, seed) {
  const players = ids.map(
    (id) =>
      game.builtins.find((b) => b.id === id) ??
      submitted(db, game, Number(id.slice(7))),
  );
  return { ...game.play(players, seed), players, seed, version: game.version };
}

export function tournament(db, game, seeds, ids = [], pilot = false) {
  if (!Number.isSafeInteger(seeds) || seeds < 1 || seeds > 10000)
    throw new Error("Use 1 to 10000 seeds");
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length)
    throw new Error("Duplicate controller");
  const entries = ids.map((id) => submitted(db, game, id));
  if (pilot) {
    const models = new Set(entries.map((e) => e.model.toLowerCase()));
    if (
      !entries.length ||
      models.size !== entries.length ||
      entries.some(
        (e) => !e.model || e.kind !== "standard" || e.prompt !== game.prompt,
      )
    )
      throw new Error(
        "Pilot requires one standard-prompt submission per model",
      );
  }
  const bots = [...game.builtins, ...entries];
  const rows = bots.map(({ id, name, model, generation }) => ({
    id,
    name,
    model,
    generation,
    wins: 0,
    draws: 0,
    losses: 0,
    forfeits: 0,
    points: 0,
  }));
  let matches = 0,
    turns = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    const run = Number(
      db
        .prepare(
          "INSERT INTO runs(game,version,seeds,roster,standings,prompt) VALUES(?,?,?,?,?,?)",
        )
        .run(
          game.id,
          game.version,
          seeds,
          JSON.stringify(bots),
          "[]",
          game.prompt,
        ).lastInsertRowid,
    );
    if (pilot) db.prepare("INSERT INTO pilots VALUES(?)").run(run);
    const record = db.prepare(
      "INSERT INTO matches(run,seed,a,b,outcome,reason,turns,failures,replay) VALUES(?,?,?,?,?,?,?,?,?)",
    );
    for (let seed = 0; seed < seeds; seed++) {
      for (const [a, first] of rows.entries())
        for (const [b, second] of rows.entries()) {
          if (a === b) continue;
          const { frames, failures } = game.play([bots[a], bots[b]], seed);
          const end = frames.at(-1);
          if (failures[0]) first.forfeits++;
          if (failures[1]) second.forfeits++;
          if (end.outcome === "draw") {
            first.draws++;
            second.draws++;
          } else if (end.outcome === "player1") {
            first.wins++;
            second.losses++;
          } else if (end.outcome === "player2") {
            second.wins++;
            first.losses++;
          } else throw new Error("Unfinished match");
          record.run(
            run,
            seed,
            first.id,
            second.id,
            end.outcome,
            end.reason,
            end.tick,
            JSON.stringify(failures),
            gzipSync(JSON.stringify(frames), { level: 1 }),
          );
          matches++;
          turns += end.tick;
        }
    }
    for (const row of rows) row.points = row.wins + row.draws / 2;
    rows.sort(
      (a, b) =>
        b.points - a.points ||
        a.forfeits - b.forfeits ||
        a.id.localeCompare(b.id),
    );
    db.prepare("UPDATE runs SET standings=? WHERE id=?").run(
      JSON.stringify(rows),
      run,
    );
    db.exec("COMMIT");
    return { run, matches, turns, rows };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
