import { DatabaseSync, backup } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { snake, database } from "./selected.mjs";
import { runJob, defaultWorkers } from "./jobs.mjs";
import { control } from "../server/jobs.mjs";
import { current, fixtures } from "../server/league.mjs";
import { openStore, replay } from "../server/store.mjs";
const dir = mkdtempSync("work/verify-"),
  path = join(dir, "copy.sqlite");
try {
  const original = new DatabaseSync(database, { readOnly: true });
  try {
    await backup(original, path);
  } finally {
    original.close();
  }
  const db = openStore(path);
  try {
    const before = current(db, snake);
    if (before.version !== snake.version)
      throw Error("Rebuild under current rules first.");
    const token = control(db, snake, {
      action: "rebuild",
      revision: before.revision,
      seeds: before.seeds,
    });
    const start = performance.now();
    const width = Number(process.argv[2] ?? defaultWorkers);
    const timer = setInterval(
      () =>
        console.log(
          db.prepare("select done,total from jobs where game=?").get(snake.id),
        ),
      30000,
    );
    let result;
    try {
      result = await runJob(db, snake, token, width);
    } finally {
      clearInterval(timer);
    }
    if (result.error) throw Error(result.error);
    if (
      !isDeepStrictEqual(
        JSON.parse(before.standings),
        JSON.parse(current(db, snake).standings),
      )
    )
      throw Error("Standings differ");
    const key = (m) => JSON.stringify([m.seed, m.a, m.b]);
    const expected = new Map(fixtures(db, before.run).map((m) => [key(m), m]));
    let mismatch = 0,
      serial = 0;
    for (const m of fixtures(db, current(db, snake).run)) {
      const old = expected.get(key(m));
      expected.delete(key(m));
      serial += JSON.parse(old?.metrics ?? "{}").ms ?? 0;
      if (
        !old ||
        m.failures !== old.failures ||
        m.outcome !== old.outcome ||
        m.turns !== old.turns ||
        m.reason !== old.reason ||
        !isDeepStrictEqual(
          replay(db, snake, old.id).frames,
          replay(db, snake, m.id).frames,
        )
      ) {
        console.error("Mismatch", key(m));
        mismatch++;
      }
    }
    console.log({
      width,
      played: result.played,
      different: mismatch,
      missing: expected.size,
      previousSimulationSeconds: serial / 1000,
      elapsedSeconds: (performance.now() - start) / 1000,
    });
    if (mismatch || expected.size) process.exitCode = 1;
  } finally {
    db.close();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
