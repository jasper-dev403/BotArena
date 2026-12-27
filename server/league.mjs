import { communityBoard } from "./community-board.mjs";
import { ratedBoard } from "./ratings.mjs";
import { decisionTimeout } from "../src/games/snake/protocol.ts";
import { gunzipSync } from "node:zlib";
// Earlier matches only stored lengths inside their compressed replay.
const historicalLengths = new WeakMap();
function lengths(db, m) {
  const known = m.metrics && JSON.parse(m.metrics).lengths;
  if (known) return known;
  if (!historicalLengths.has(db)) historicalLengths.set(db, new Map());
  const cache = historicalLengths.get(db);
  if (!cache.has(m.id)) {
    const { replay } = db
      .prepare("SELECT replay FROM matches WHERE id=?")
      .get(m.id);
    cache.set(
      m.id,
      JSON.parse(gunzipSync(replay))
        .at(-1)
        .snakes.map((s) => s.length),
    );
  }
  return cache.get(m.id);
}
export function current(db, game) {
  return db
    .prepare(
      "SELECT league.run,revision,updated,seeds,version,roster,standings FROM league JOIN runs ON runs.id=league.run WHERE league.game=?",
    )
    .get(game.id);
}
export function fixtures(db, run) {
  return db
    .prepare(
      `SELECT m.id,m.seed,m.a,m.b,m.outcome,m.reason,m.turns,m.failures,t.metrics
  FROM fixtures f JOIN matches m ON m.id=f.match LEFT JOIN telemetry t ON t.match=m.id
  WHERE f.run=? ORDER BY m.seed,m.id`,
    )
    .all(run);
}
export function summarize(bots, matches) {
  const map = new Map(
    bots.map(({ id, name, model }) => [
      id,
      { id, name, model, wins: 0, losses: 0, draws: 0, forfeits: 0, points: 0 },
    ]),
  );
  for (const m of matches) {
    const a = map.get(m.a),
      b = map.get(m.b);
    const failures = JSON.parse(m.failures);
    if (failures[0]) a.forfeits++;
    if (failures[1]) b.forfeits++;
    if (m.outcome === "draw") {
      a.draws++;
      b.draws++;
    } else if (m.outcome === "player1") {
      a.wins++;
      b.losses++;
    } else if (m.outcome === "player2") {
      b.wins++;
      a.losses++;
    } else throw Error("Incomplete match");
  }
  const rows = [...map.values()];
  for (const r of rows) r.points = r.wins + r.draws / 2;
  return rows.sort(
    (a, b) =>
      b.points - a.points ||
      a.forfeits - b.forfeits ||
      a.id.localeCompare(b.id),
  );
}
export function quarantined(db, id) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='quarantine'",
      )
      .get()
  )
    return false;
  return !!db.prepare("SELECT 1 FROM quarantine WHERE entry=?").get(id);
}
export function listEntries(db, game) {
  return db
    .prepare(
      `SELECT e.id,e.name,o.label,o.slot,COALESCE(s.enabled,0) AS shared,COALESCE(v.model,e.model) AS model,e.version,e.created,e.generation,
    CASE WHEN p.kind='standard' AND p.text<>? THEN 'Earlier standard prompt' ELSE p.kind END AS kind,
    COALESCE(r.status,'pending') AS status,COALESCE(r.official,0) AS official FROM entries e
    LEFT JOIN official_slots o ON o.entry=e.id LEFT JOIN sharing s ON s.entry=e.id LEFT JOIN verified_models v ON v.entry=e.id LEFT JOIN prompts p ON p.entry=e.id LEFT JOIN reviews r ON r.entry=e.id WHERE game=? ORDER BY e.id DESC`,
    )
    .all(game.prompt, game.id)
    .map((row) =>
      quarantined(db, row.id) ? { ...row, quarantined: true } : row,
    );
}
export function board(db, game, admin = false) {
  const active = current(db, game);
  const entries = listEntries(db, game);
  const names = new Map(entries.map((e) => ["script-" + e.id, e.name]));
  const official = new Map(
    entries
      .filter((e) => e.official && e.status === "active")
      .map((e) => ["script-" + e.id, e.model]),
  );
  const matches = active ? fixtures(db, active.run) : [];
  const standings = active
    ? JSON.parse(active.standings).map((row) => ({
        ...row,
        name: names.get(row.id) ?? row.name,
        model: admin ? (official.get(row.id) ?? row.model) : undefined,
        official: official.has(row.id),
      }))
    : [];
  return {
    revision: active?.revision ?? 0,
    community: communityBoard(db, game, entries),
    updated: active?.updated,
    seeds: active?.seeds ?? 3,
    version: active?.version ?? game.version,
    ...ratedBoard(standings, modelRows(official, matches), matches),
    matches: matches.map(({ metrics, failures, ...m }) => ({
      ...m,
      lengths: game.id === "snake" ? lengths(db, { ...m, metrics }) : undefined,
    })),
    ...(admin ? { entries, profile: profile(matches) } : {}),
  };
}
function profile(matches) {
  const bots = new Map();
  let ms = 0,
    limitMs = 0,
    limitDraws = 0,
    measured = 0,
    turns = 0,
    limits = 0;
  for (const m of matches) {
    turns += m.turns;
    if (m.reason === "Turn limit") {
      limits++;
      if (m.outcome === "draw") limitDraws++;
    }
    if (!m.metrics) continue;
    const metrics = JSON.parse(m.metrics);
    if (metrics.reused) continue;
    measured++;
    ms += metrics.ms;
    if (m.reason === "Turn limit") limitMs += metrics.ms;
    for (const [s, id] of [m.a, m.b].entries()) {
      const r = bots.get(id) ?? {
        id,
        count: 0,
        sum: 0,
        max: 0,
        hist: {},
        heap: 0,
        cpuMax: null,
        retries: 0,
        stalls: 0,
        cached: 0,
        timeouts: 0,
      };
      const d = metrics.seats[s];
      if (d.cpuMax != null) r.cpuMax = Math.max(r.cpuMax ?? 0, d.cpuMax);
      r.retries += d.retries ?? 0;
      r.stalls += d.stalls ?? 0;
      r.cached += d.cached ?? 0;
      if (JSON.parse(m.failures)[s] === decisionTimeout) r.timeouts++;
      r.count += d.count;
      r.sum += d.sum;
      r.max = Math.max(r.max, d.max);
      r.heap = Math.max(r.heap, d.heap ?? 0);
      for (const [k, v] of Object.entries(d.hist))
        r.hist[k] = (r.hist[k] ?? 0) + v;
      bots.set(id, r);
    }
  }
  return {
    measured,
    turns,
    limits,
    limitDraws,
    limitShare: ms ? limitMs / ms : 0,
    rate: ms ? (1000 * measured) / ms : 0,
    bots: [...bots.values()].map((r) => {
      function quantile(q) {
        let n = 0;
        for (const k of Object.keys(r.hist)
          .map(Number)
          .sort((a, b) => a - b)) {
          n += r.hist[k];
          if (n >= r.count * q) return k / 1000;
        }
        return 0;
      }
      return {
        id: r.id,
        count: r.count,
        avg: r.sum / r.count,
        max: r.max,
        p50: quantile(0.5),
        p95: quantile(0.95),
        heap: r.heap,
        cpuMax: r.cpuMax,
        retries: r.retries,
        stalls: r.stalls,
        cached: r.cached,
        timeouts: r.timeouts,
      };
    }),
  };
}
// Explicit allowlist. A historical roster can contain private code and prompts.
export function publicRecording(record, entries) {
  return {
    run: record.run,
    frames: record.frames,
    seed: record.seed,
    failures: record.failures,
    players: record.players.map(({ id, name, source }) => {
      if (!id.startsWith("script-")) return { id, name, source };
      const entry = entries.find(
        (e) => "script-" + e.id === id && e.status === "active",
      );
      if (!entry) throw Error("Entry unavailable");
      return { id, name: entry.name, ...(entry.shared ? { source } : {}) };
    }),
  };
}
export function modelRows(official, matches) {
  const stats = new Map(
    [...official.keys()].map((id) => [id, { games: 0, points: 0 }]),
  );
  for (const { a, b, outcome } of matches) {
    if (official.get(a) === official.get(b)) continue;
    for (const [id, win] of [
      [a, "player1"],
      [b, "player2"],
    ]) {
      const entry = stats.get(id);
      if (!entry) continue;
      entry.games++;
      entry.points += outcome === "draw" ? 0.5 : Number(outcome === win);
    }
  }
  const groups = new Map();
  for (const [id, { games, points }] of stats) {
    if (!games) continue;
    const name = official.get(id);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push({ id, score: points / games, games });
  }
  return [...groups]
    .map(([name, scripts]) => ({
      name,
      scripts,
      mean: scripts.reduce((total, s) => total + s.score, 0) / scripts.length,
    }))
    .sort((a, b) => b.mean - a.mean || a.name.localeCompare(b.name));
}
export function admission(entries, id, game, official) {
  const first = entries.find((e) => e.id === id && e.status === "pending");
  if (!first || Boolean(first.slot) !== official)
    throw Error("Select a pending entry in the correct queue.");
  if (first.quarantined)
    throw Error("Imported submissions are restricted to isolated review.");
  if (!official) return { ids: [id], replace: [] };
  const group = entries.filter(
    (e) => e.label === first.label && e.status === "pending",
  );
  if (
    group.length !== 3 ||
    new Set(group.map((e) => e.slot)).size !== 3 ||
    group.some((e) => e.version !== game.version)
  )
    throw Error("Save all three outputs under the current rules first.");
  const replace = entries
    .filter(
      (e) =>
        e.status === "active" &&
        e.official &&
        e.model.toLowerCase() === first.label.toLowerCase(),
    )
    .map((e) => e.id);
  return { ids: group.map((e) => e.id), replace };
}

// Bind selection to all three saved IDs so a stale tab cannot admit a changed draft.
export function jobAdmission(entries, game, { action, id, draftIds }) {
  if (draftIds === undefined) {
    return action === "approve" || action === "rankModel"
      ? admission(entries, id, game, action === "rankModel")
      : { ids: [], replace: [] };
  }
  if (
    !["rankModel", "rebuild"].includes(action) ||
    id != null ||
    !Array.isArray(draftIds) ||
    !draftIds.length ||
    draftIds.length > entries.length ||
    !draftIds.every(Number.isSafeInteger) ||
    new Set(draftIds).size !== draftIds.length
  )
    throw Error("Invalid draft selection.");
  const remaining = new Set(draftIds),
    ids = [],
    replace = [];
  for (const next of draftIds) {
    if (!remaining.has(next)) continue;
    const group = admission(entries, next, game, true);
    for (const member of group.ids) {
      if (!remaining.delete(member))
        throw Error("Draft changed. Refresh and select all three outputs.");
      ids.push(member);
    }
    replace.push(...group.replace);
  }
  return { ids, replace };
}
