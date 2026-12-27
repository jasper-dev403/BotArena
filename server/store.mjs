import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

export function openStore(path = "work/league.sqlite") {
  if (path === "work/league.sqlite") mkdirSync("work", { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS community_games(
    game TEXT, rules TEXT, seed INTEGER, a TEXT, b TEXT, outcome TEXT, moves TEXT,
    PRIMARY KEY(game,seed,a,b));
  CREATE TABLE IF NOT EXISTS official_slots(entry INTEGER PRIMARY KEY REFERENCES entries(id), label TEXT NOT NULL, slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 3));
  CREATE TABLE IF NOT EXISTS retired(id INTEGER PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS sharing(entry INTEGER PRIMARY KEY REFERENCES entries(id), enabled INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS jobs(game TEXT PRIMARY KEY, token TEXT, state TEXT, spec TEXT, done INTEGER, total INTEGER, detail TEXT, updated INTEGER);
  CREATE TABLE IF NOT EXISTS checkpoints(game TEXT,seed INTEGER,a TEXT,b TEXT,outcome TEXT,reason TEXT,turns INTEGER,failures TEXT,replay BLOB,metrics TEXT,PRIMARY KEY(game,seed,a,b));
  CREATE TABLE IF NOT EXISTS league(game TEXT PRIMARY KEY, run INTEGER REFERENCES runs(id), revision INTEGER DEFAULT 1, updated TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS fixtures(run INTEGER REFERENCES runs(id), match INTEGER REFERENCES matches(id), PRIMARY KEY(run,match));
  CREATE TABLE IF NOT EXISTS reviews(entry INTEGER PRIMARY KEY REFERENCES entries(id), status TEXT, official INTEGER DEFAULT 0, updated TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS telemetry(match INTEGER PRIMARY KEY REFERENCES matches(id), metrics TEXT);
  CREATE TABLE IF NOT EXISTS verified_models(entry INTEGER PRIMARY KEY REFERENCES entries(id),model TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS admin_login(id INTEGER PRIMARY KEY CHECK(id=1), digest TEXT, expires INTEGER);
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY, game TEXT NOT NULL, version TEXT NOT NULL,
    name TEXT NOT NULL, model TEXT NOT NULL, generation TEXT NOT NULL,
    source TEXT NOT NULL, digest TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(game,version,digest,model,generation));
  CREATE TABLE IF NOT EXISTS prompts (
    entry INTEGER PRIMARY KEY REFERENCES entries(id), kind TEXT, text TEXT);
  CREATE TABLE IF NOT EXISTS pilots (run INTEGER PRIMARY KEY REFERENCES runs(id));
  CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY, game TEXT NOT NULL, version TEXT NOT NULL,
    created TEXT DEFAULT CURRENT_TIMESTAMP, seeds INTEGER NOT NULL,
    roster TEXT NOT NULL, standings TEXT NOT NULL, prompt TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY, run INTEGER REFERENCES runs(id), seed INTEGER,
    a TEXT,b TEXT, outcome TEXT, reason TEXT, turns INTEGER, failures TEXT, replay BLOB,
    UNIQUE(run,seed,a,b));`);
  // Preserve the first local database, which keyed submissions by source alone.
  if (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='scripts'",
      )
      .get()
  ) {
    db.exec(
      "INSERT OR IGNORE INTO entries SELECT * FROM scripts WHERE id NOT IN (SELECT id FROM retired)",
    );
  }
  return db;
}
export function saveScript(db, game, data, quarantine = false) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const id = insertScript(db, game, data);
    if (quarantine) {
      db.exec(
        "CREATE TABLE IF NOT EXISTS quarantine(entry INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE)",
      );
      db.prepare("INSERT INTO quarantine VALUES(?)").run(id);
    }
    db.exec("COMMIT");
    return id;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
function insertScript(db, game, data) {
  const { name, source, model = "", generation = "" } = data;
  if (
    [name, source, model, generation].some((x) => typeof x !== "string") ||
    !name.trim() ||
    name.length > 40 ||
    !source.trim() ||
    Buffer.byteLength(source) > 32768 ||
    model.length > 100 ||
    generation.length > 160 ||
    source.includes("\0")
  )
    throw new Error("Invalid name, metadata or source size");
  const { kind = "unspecified", customPrompt = "" } = data;

  if (
    !["standard", "custom", "manual", "unspecified"].includes(kind) ||
    typeof customPrompt !== "string" ||
    customPrompt.length > 12000
  )
    throw new Error("Invalid prompt metadata");
  const digest = createHash("sha256").update(source).digest("hex");
  const result = db
    .prepare(
      "INSERT OR IGNORE INTO entries(id,game,version,name,model,generation,source,digest) VALUES((SELECT COALESCE(MAX(id),0)+1 FROM (SELECT id FROM entries UNION ALL SELECT id FROM retired)),?,?,?,?,?,?,?)",
    )
    .run(
      game.id,
      game.version,
      name.trim(),
      model.trim() || (kind === "standard" ? name.trim() : ""),
      generation.trim(),
      source,
      digest,
    );
  if (!result.changes)
    throw new Error(
      "Already saved. Use distinct notes for separate generations.",
    );
  const id = Number(result.lastInsertRowid);
  db.prepare("INSERT INTO prompts VALUES(?,?,?)").run(
    id,
    kind,
    kind === "standard" ? game.prompt : kind === "custom" ? customPrompt : "",
  );
  db.prepare("INSERT INTO sharing VALUES(?,?)").run(
    id,
    Number(data.share === true),
  );
  return id;
}
export function overview(db, game) {
  return {
    scripts: db
      .prepare(
        "SELECT id,name,model,generation,digest,created,version,kind FROM entries LEFT JOIN prompts ON entry=id WHERE game=? ORDER BY id DESC",
      )
      .all(game.id),
    runs: db
      .prepare(
        "SELECT id,created,seeds,version,EXISTS(SELECT 1 FROM pilots WHERE run=runs.id) AS pilot FROM runs WHERE game=? ORDER BY id DESC",
      )
      .all(game.id),
  };
}
export function report(db, game, id) {
  const run = db
    .prepare("SELECT id,standings,prompt FROM runs WHERE game=? AND id=?")
    .get(game.id, id);
  if (!run) return null;
  const matches = db
    .prepare(
      "SELECT id,seed,a,b,outcome,turns,reason,failures FROM matches WHERE run=? ORDER BY seed,id",
    )
    .all(id);
  return { ...run, standings: JSON.parse(run.standings), matches };
}
export function replay(db, game, id) {
  const row = db
    .prepare(
      "SELECT run,version,replay,roster,a,b,seed,failures FROM matches JOIN runs ON runs.id=matches.run WHERE matches.id=? AND game=?",
    )
    .get(id, game.id);
  if (!row) return null;
  const roster = JSON.parse(row.roster);
  return {
    run: row.run,
    version: row.version,
    frames: JSON.parse(gunzipSync(row.replay).toString()),
    players: [row.a, row.b].map((id) => roster.find((p) => p.id === id)),
    seed: row.seed,
    failures: JSON.parse(row.failures),
  };
}
export function saveOfficial(
  db,
  game,
  { name, outputs, notes = "", share = false },
) {
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 36 ||
    /[\x00-\x1f]/.test(name) ||
    typeof notes !== "string" ||
    notes.length > 120 ||
    !Array.isArray(outputs) ||
    !outputs.length ||
    outputs.length > 3
  )
    throw Error("Enter a model name and one to three scripts.");
  const label = name.trim();
  db.exec("BEGIN IMMEDIATE");
  try {
    const pending = db
      .prepare(
        "SELECT label,slot FROM official_slots o JOIN entries e ON e.id=o.entry LEFT JOIN reviews r ON r.entry=e.id WHERE game=? AND COALESCE(r.status,'pending')='pending'",
      )
      .all(game.id)
      .filter((e) => e.label.toLowerCase() === label.toLowerCase());
    if (pending.some((e) => e.label !== label))
      throw Error("Use the existing draft’s spelling.");
    const used = new Set(pending.map((e) => e.slot));
    const ids = [];
    for (const { slot, source } of outputs) {
      if (![1, 2, 3].includes(slot) || used.has(slot))
        throw Error("Output already saved or invalid. Refresh the model list.");
      used.add(slot);
      // Keep identical independent generations distinct, including repeat batches.
      const serial = db
        .prepare(
          "SELECT COALESCE(MAX(id),0)+1 n FROM (SELECT id FROM entries UNION ALL SELECT id FROM retired)",
        )
        .get().n;
      if (
        typeof source !== "string" ||
        !source.trim() ||
        Buffer.byteLength(source) > 32768 ||
        source.includes("\0")
      )
        throw Error(
          "Output " + slot + " must be 1–32,768 bytes of JavaScript.",
        );
      if (/^\s*\x60{3}/.test(source))
        throw Error(
          "Remove Markdown fences from output " + slot + " before saving.",
        );
      const id = insertScript(db, game, {
        name: label + " · " + slot,
        source,
        model: label,
        generation:
          "Run #" + serial + (notes.trim() ? " · " + notes.trim() : ""),
        kind: "standard",
        share,
      });
      db.prepare("INSERT INTO official_slots VALUES(?,?,?)").run(
        id,
        label,
        slot,
      );
      ids.push(id);
    }
    db.exec("COMMIT");
    return { ids };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
