import { current, listEntries } from "./league.mjs";

export function manage(db, game, { action, id, name, revision }) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const league = current(db, game);
    if (!league || league.revision !== revision)
      throw Error("Standings changed. Refresh before editing.");
    const entries = listEntries(db, game);
    const target = entries.find((e) => e.id === id);
    if (!target) throw Error("Unknown entry");
    if (action === "rejectPending") {
      if (target.status !== "pending" || target.slot || target.official)
        throw Error("Refresh the community review queue.");
      const job = db
        .prepare(
          "SELECT spec FROM jobs WHERE game=? AND state IN ('running','paused','failed')",
        )
        .get(game.id);
      if (job) {
        const spec = JSON.parse(job.spec);
        if (
          spec.id === id ||
          spec.ids?.includes(id) ||
          spec.draftIds?.includes(id)
        )
          throw Error("This submission is in the unfinished tournament.");
      }
      // Only the queue changes. A revision bump would invalidate saved games.
      db.prepare(
        "INSERT INTO reviews(entry,status,official) VALUES(?,'rejected',0) ON CONFLICT(entry) DO UPDATE SET status='rejected', updated=CURRENT_TIMESTAMP",
      ).run(id);
      db.exec("COMMIT");
      return { played: 0 };
    }
    if (action === "rename") {
      if (
        typeof name !== "string" ||
        !name.trim() ||
        name.length > 40 ||
        /[\x00-\x1f]/.test(name)
      )
        throw Error("Use a name of 1–40 characters.");
      if (
        JSON.parse(league.roster).some(
          (b) =>
            !b.id.startsWith("script-") &&
            b.name.toLowerCase() === name.trim().toLowerCase(),
        ) ||
        entries.some(
          (e) =>
            e.id !== id &&
            e.status === "active" &&
            e.name.toLowerCase() === name.trim().toLowerCase(),
        )
      )
        throw Error("Another ranked bot has this name.");
      db.prepare("UPDATE entries SET name=? WHERE id=?").run(name.trim(), id);
      // The verified model label is independent of an individual script's display name.
    } else if (action === "hide") {
      db.prepare("UPDATE sharing SET enabled=0 WHERE entry=?").run(id);
    } else if (action === "delete") {
      if (!["removed", "rejected"].includes(target.status))
        throw Error("Only archived bots can be deleted");
      const key = "script-" + id;
      const replace = db.prepare(
        "UPDATE runs SET roster=?,standings=? WHERE id=?",
      );
      for (const run of db
        .prepare("SELECT id,roster,standings FROM runs WHERE game=?")
        .all(game.id)) {
        const bots = JSON.parse(run.roster);
        if (!bots.some((b) => b.id === key)) continue;
        if (run.id === league.run) throw Error("Bot is still ranked");
        // Retain historical positions, but strip the deleted bot's identifying data.
        const anonymize = (b) =>
          b.id !== key ? b : { id: key, name: "Deleted bot" };
        const standings = JSON.parse(run.standings).map((b) =>
          b.id !== key
            ? b
            : {
                ...anonymize(b),
                wins: b.wins,
                draws: b.draws,
                losses: b.losses,
                points: b.points,
                forfeits: b.forfeits,
              },
        );
        replace.run(
          JSON.stringify(bots.map(anonymize)),
          JSON.stringify(standings),
          run.id,
        );
      }
      if (target.quarantined)
        db.prepare("DELETE FROM quarantine WHERE entry=?").run(id);
      for (const table of [
        "official_slots",
        "reviews",
        "sharing",
        "prompts",
        "verified_models",
      ])
        db.prepare("DELETE FROM " + table + " WHERE entry=?").run(id);
      db.prepare("INSERT INTO retired VALUES(?)").run(id);
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE name='scripts' AND type='table'",
          )
          .get()
      )
        db.prepare("DELETE FROM scripts WHERE id=?").run(id);
      db.prepare("DELETE FROM entries WHERE id=?").run(id);
    } else throw Error("Unknown operation");
    db.prepare(
      "UPDATE league SET revision=revision+1,updated=CURRENT_TIMESTAMP WHERE game=?",
    ).run(game.id);
    db.exec("COMMIT");
    return { played: 0 };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
