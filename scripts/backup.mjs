import { backup, DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
mkdirSync("work/backups", { recursive: true });
const path =
  "work/backups/" +
  new Date().toISOString().replaceAll(":", "-") +
  "-" +
  randomUUID() +
  ".sqlite";
const db = new DatabaseSync("work/league.sqlite", { readOnly: true });
try {
  await backup(db, path);
} finally {
  db.close();
}
const copy = new DatabaseSync(path, { readOnly: true });
try {
  if (copy.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
    throw Error("Backup integrity check failed");
  console.log("Verified backup", path);
} finally {
  copy.close();
}
