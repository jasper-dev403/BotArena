import { DatabaseSync, backup } from "node:sqlite";
import {
  existsSync,
  copyFileSync,
  constants,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { openStore } from "../server/store.mjs";
import { current, fixtures } from "../server/league.mjs";
import { control } from "../server/jobs.mjs";
import { runJob, defaultWorkers } from "./jobs.mjs";
import { snake, database } from "./selected.mjs";
const tmp = database + ".migrating";
if (existsSync(database) || existsSync(tmp))
  throw Error("A league or migration already exists.");
const original = new DatabaseSync("work/reference.sqlite", { readOnly: true });
try {
  await backup(original, tmp);
} finally {
  original.close();
}
const db = openStore(tmp);
try {
  const old = current(db, snake);
  if (
    old?.version !== "snake-reference-1" ||
    db.prepare("SELECT 1 FROM jobs").get()
  )
    throw Error("Expected an idle reference board.");
  db.exec("DELETE FROM admin_login");
  db.prepare("UPDATE entries SET version=? WHERE game=? AND version=?").run(
    snake.version,
    snake.id,
    old.version,
  );
  const token = control(db, snake, {
    action: "rebuild",
    revision: old.revision,
    seeds: old.seeds,
  });
  const timer = setInterval(
    () => console.log(db.prepare("SELECT done,total FROM jobs").get()),
    10000,
  );
  let result;
  try {
    result = await runJob(db, snake, token, defaultWorkers);
  } finally {
    clearInterval(timer);
  }
  if (result.error) throw Error(result.error);
  const now = current(db, snake),
    games = fixtures(db, now.run);
  if (
    now.version !== snake.version ||
    games.some((m) => JSON.parse(m.metrics).engine !== "v8") ||
    db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok"
  )
    throw Error("Invalid rebuild");
  const key = (m) => JSON.stringify([m.a, m.b, m.seed]);
  const previous = new Map(fixtures(db, old.run).map((m) => [key(m), m]));
  if (
    previous.size !== games.length ||
    games.some((m) => !previous.has(key(m)))
  )
    throw Error("Schedule changed");
  console.log({
    played: result.played,
    changed: games.filter((m) =>
      ["outcome", "reason", "turns", "failures"].some(
        (k) => m[k] !== previous.get(key(m))[k],
      ),
    ).length,
    sameStandings: old.standings === now.standings,
  });
} finally {
  db.close();
}
copyFileSync(tmp, database, constants.COPYFILE_EXCL);
unlinkSync(tmp);
writeFileSync("work/Snake-V8-prompt.txt", snake.prompt);
