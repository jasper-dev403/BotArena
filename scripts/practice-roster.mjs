// The hosted practice Worker only runs owner-reviewed, pinned official outputs.
// Pin changes explicitly. Never bundle the inbox, community entries or future drafts.
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "acorn";
import { protocol } from "../src/games/snake/protocol.ts";
import { listEntries, current } from "../server/league.mjs";
const db = new DatabaseSync("work/league.sqlite", { readOnly: true });
const hash = (s) => createHash("sha256").update(s).digest("hex");
const dir = "work/practice/";
mkdirSync(dir, { recursive: true });
try {
  db.exec("BEGIN");
  const league = current(db, protocol);
  if (league?.version !== protocol.version) throw Error("Ruleset mismatch");
  const roster = JSON.parse(league.roster);
  const eligible = listEntries(db, protocol).filter(
    (e) => e.status === "active" && e.slot && e.official && !e.quarantined,
  );
  const candidates = eligible
    .map((e) => {
      const row = roster.find((r) => r.id === "script-" + e.id);
      if (
        !row ||
        typeof row.source !== "string" ||
        hash(row.source) !==
          db.prepare("SELECT digest FROM entries WHERE id=?").get(e.id).digest
      )
        throw Error("Roster mismatch at " + e.id);
      return {
        id: e.id,
        name: e.name,
        digest: hash(row.source),
        source: row.source,
      };
    })
    .sort((a, b) => a.id - b.id);
  const manifest = dir + "approved.json";
  if (!candidates.length) throw Error("Rank an official model before setting up hosted practice.");
  if (process.argv.includes("--pin-reviewed")) {
    writeFileSync(
      manifest,
      JSON.stringify(
        candidates.map(({ source, ...entry }) => entry),
        null,
        2,
      ),
      { flag: "wx" },
    );
  }
  const pins = JSON.parse(readFileSync(manifest, "utf8"));
  const ranked = process.argv.includes("--ranked");
  const chosen = candidates.filter((c) => {
    const pin = pins.find((p) => p.id === c.id);
    if (pin && pin.digest !== c.digest)
      throw Error("Changed source for pinned opponent " + c.id);
    return ranked || !!pin;
  });
  if (!chosen.length) throw Error("No approved active practice scripts");
  const revision = hash(
    JSON.stringify(chosen.map((c) => [c.id, c.digest])) + protocol.version,
  );
  const functions = chosen.map(({ id, source }) => {
    const program = parse('"use strict";\n' + source, { ecmaVersion: 2024 });
    // Owner-approved code only. These checks catch mistakes, not hostile JS.
    function inspect(node) {
      if (!node || typeof node !== "object") return;
      if (
        node.type === "ImportExpression" ||
        (node.type === "Identifier" &&
          /^(globalThis|selfGlobal|fetch|WebSocket|XMLHttpRequest|caches|navigator|process|require|eval|Function|constructor|__proto__|addEventListener|setInterval|setTimeout|crypto|Date|performance|WebAssembly|console|players|revision|playerKeys)$/.test(
            node.name,
          ))
      )
        throw Error("Unsupported practice API in script " + id);
      Object.values(node).forEach(inspect);
    }
    inspect(program);
    if (
      /\b(globalThis|eval|Function|process|fetch|require|import|WebSocket|WebAssembly|prototype|constructor|__proto__|Date|crypto|performance|setTimeout|export|async|await|random)\b/.test(
        source,
      )
    )
      throw Error("Review unsupported API in script " + id);
    return id + ":(input)=>{\n" + source + "\n;return decide(input);\n}";
  });
  writeFileSync(
    dir + "players.mjs",
    "export const revision=" +
      JSON.stringify(revision) +
      ";\nexport const playerKeys=" +
      JSON.stringify(
        Object.fromEntries(
          chosen.map((c) => [c.id, hash(protocol.version + ":" + c.digest)]),
        ),
      ) +
      ";\nexport const players={\n" +
      functions.join(",\n") +
      "\n};\n",
  );
  writeFileSync(
    dir + "staged.json",
    JSON.stringify({
      revision,
      entries: chosen.map(({ id, name, digest }) => ({ id, name, digest })),
    }),
  );
  console.log(
    "Prepared",
    chosen.length,
    "pinned official opponents in private staging.",
    eligible.length - chosen.length,
    "unapproved entries skipped.",
  );
} finally {
  db.close();
}
