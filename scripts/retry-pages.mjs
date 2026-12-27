import { DatabaseSync } from "node:sqlite";
import { publishResults } from "../server/pages.mjs";
const db = new DatabaseSync("work/league.sqlite");
try {
  const sent = await publishResults(db, true);
  if (sent === undefined)
    console.error("No completed tournament ready for publication.");
  if (!sent) process.exitCode = 1;
} finally {
  db.close();
}
