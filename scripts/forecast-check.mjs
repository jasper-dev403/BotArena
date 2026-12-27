// Compare a saved replay manifest with scored games, read-only.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";

const projection = JSON.parse(readFileSync("work/forecast.json", "utf8"));
const db = new DatabaseSync("work/league.sqlite", { readOnly: true });
let checked = 0;
const differences = [];
try {
  db.exec("BEGIN");
  const query = db.prepare(`
 SELECT m.replay,m.failures,m.outcome,m.reason,m.turns FROM league l
 JOIN fixtures f ON f.run=l.run JOIN matches m ON m.id=f.match
 JOIN runs r ON r.id=l.run
 WHERE l.game='snake' AND r.version=?1 AND m.seed=?2 AND m.a=?3 AND m.b=?4
 UNION ALL
 SELECT c.replay,c.failures,c.outcome,c.reason,c.turns FROM checkpoints c
 JOIN jobs j ON j.game=c.game WHERE c.game='snake' AND json_extract(j.spec,'$.version')=?1
 AND c.seed=?2 AND c.a=?3 AND c.b=?4`);
  for (const m of projection.results) {
    const rows = query.all({
      "?1": projection.version,
      "?2": m.seed,
      "?3": m.a,
      "?4": m.b,
    });
    if (!rows.length) continue;
    checked++;
    for (const r of rows) {
      const hash = createHash("sha256")
        .update(gunzipSync(r.replay))
        .digest("hex");
      if (
        hash !== m.hash ||
        m.failures !== r.failures ||
        m.outcome !== r.outcome ||
        m.reason !== r.reason ||
        m.turns !== r.turns
      ) {
        differences.push([m.seed, m.a, m.b]);
        break;
      }
    }
  }
} finally {
  db.close();
}
if (differences.length) {
  console.log("Mismatch detected", differences);
  process.exitCode = 1;
} else console.log(checked, "matching V8 replays");
