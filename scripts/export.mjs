import { publicReadme } from "./public-readme.mjs";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync } from "node:fs";
import { board, listEntries, publicRecording } from "../server/league.mjs";
import { replay } from "../server/store.mjs";
import { protocol } from "../src/games/snake/protocol.ts";
const db = new DatabaseSync("work/league.sqlite", { readOnly: true });
try {
  db.exec("BEGIN");
  const snapshot = board(db, protocol);
  if (!snapshot.standings.length || snapshot.version !== protocol.version)
    throw Error(
      "Complete a local league with the current rules before exporting.",
    );
  if (existsSync("work/practice/public.json")) {
    const live = JSON.parse(readFileSync("work/practice/public.json", "utf8"));
    const official = new Set(
      snapshot.models.flatMap((m) => m.scripts.map((s) => s.id)),
    );
    snapshot.practiceIds =
      live.version === snapshot.version
        ? live.ids.filter(
            (id) => Number.isSafeInteger(id) && official.has("script-" + id),
          )
        : [];
  }
  const entries = listEntries(db, protocol);
  const shared = entries.filter((e) => e.status === "active" && e.shared);
  console.log(
    "Submitted source included in this export",
    shared.map((e) => e.name),
  );
  const allowed = new Set(shared.map((e) => "script-" + e.id));
  let rawBytes = 0,
    packedBytes = 0;
  const resultsOnly = process.argv.includes("--results-only");
  if (resultsOnly && shared.length)
    throw Error("Review shared source manually before publishing.");
  if (resultsOnly && !/^pages-results-[a-zA-Z0-9]{6}$/.test(process.argv[3]))
    throw Error("Invalid results directory");
  const root = resultsOnly
    ? "work/" + process.argv[3] + "/"
    : "dist-spectator/";
  const dir = root + "data/";
  mkdirSync(dir + "matches", { recursive: true });
  for (const m of snapshot.matches) {
    const data = publicRecording(replay(db, protocol, m.id), entries);
    for (const player of data.players) {
      if (
        player.id.startsWith("script-") &&
        player.source !== undefined &&
        !allowed.has(player.id)
      )
        throw Error("Private source in replay " + m.id);
    }
    const raw = Buffer.from(JSON.stringify(data));
    const packed = gzipSync(raw, { level: 3 });
    if (!gunzipSync(packed).equals(raw))
      throw Error("Replay compression mismatch");
    rawBytes += raw.length;
    packedBytes += packed.length;
    writeFileSync(dir + "matches/" + m.id + ".bin", packed);
  }
  writeFileSync(dir + "board.json", JSON.stringify(snapshot));
  writeFileSync(root + ".nojekyll", "");
  const docs = root + "benchmark/";
  mkdirSync(docs, { recursive: true });
  for (const f of ["engine.ts", "controllers.ts", "match.ts", "protocol.ts"])
    copyFileSync("src/games/snake/" + f, docs + f);
  copyFileSync(
    "node_modules/@jitl/quickjs-wasmfile-release-sync/LICENSE",
    docs + "quickjs-LICENSE.txt",
  );
  copyFileSync("server/ratings.mjs", docs + "ratings.mjs");
  copyFileSync("server/ratings.test.mjs", docs + "ratings.test.mjs");
  copyFileSync("src/games/snake/engine.test.mjs", docs + "engine.test.mjs");
  writeFileSync(
    docs + "rules.test.mjs",
    readFileSync("tests/snake.test.mjs", "utf8").replaceAll(
      "../src/games/snake/",
      "./",
    ),
  );
  copyFileSync("scripts/check-public.mjs", docs + "check.mjs");
  writeFileSync(docs + "starter.js", protocol.template + "\n");
  writeFileSync(
    docs + "prompt.md",
    "# Standard prompt\n\n" +
      String.fromCharCode(96).repeat(3) +
      "text\n" +
      protocol.prompt +
      "\n" +
      String.fromCharCode(96).repeat(3) +
      "\n",
  );
  writeFileSync(root + "README.md", publicReadme(snapshot));
  db.exec("COMMIT");
  console.log(
    "Exported",
    snapshot.matches.length,
    "public replays to " + root,
    (rawBytes / 1048576).toFixed(1),
    "MiB reduced to",
    (packedBytes / 1048576).toFixed(1),
    "MiB",
  );
} finally {
  db.close();
}
