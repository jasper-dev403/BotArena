// Read only the last published board. No script executions or job changes.
import { DatabaseSync } from "node:sqlite";
import { board } from "../server/league.mjs";
import { protocol } from "../src/games/snake/protocol.ts";
import { modelRecord } from "../src/results.ts";

const db = new DatabaseSync("work/league.sqlite", { readOnly: true });
let data;
try {
  db.exec("BEGIN");
  data = board(db, protocol);
} finally {
  db.close();
}
const { models, matches, seeds } = data;
const ids = (model) => model.scripts.map((s) => s.id);
const pct = (n) => (100 * n).toFixed(2) + "%";
const span = (values) =>
  values.length
    ? pct(Math.min(...values)) + " – " + pct(Math.max(...values))
    : "—";
const seedsUsed = Array.from({ length: seeds }, (_, i) => i);
const outside = (m, set) => !set.has(m.a) && !set.has(m.b);
console.log(
  matches.length,
  "games,",
  seeds,
  "seeds. Score ranges are sensitivity checks, not confidence intervals.",
);
console.table(
  models.map((model) => {
    const group = ids(model);
    const full = modelRecord(matches, group);
    if (!full || Math.abs(full.score - model.mean) > 1e-10)
      throw Error("Score mismatch for " + model.name);
    const result = (samples) =>
      span(
        samples
          .map((sample) => modelRecord(sample, group)?.score)
          .filter(Number.isFinite),
      );
    return {
      model: model.name,
      score: pct(full.score),
      "W/D/L": [full.wins, full.draws, full.losses].join("/"),
      "single output": span(model.scripts.map((s) => s.score)),
      "single seed": result(
        seedsUsed.map((seed) => matches.filter((m) => m.seed === seed)),
      ),
      "omit one seed": result(
        seeds > 1
          ? seedsUsed.map((seed) => matches.filter((m) => m.seed !== seed))
          : [],
      ),
      "omit one rival model": result(
        models
          .filter((r) => r !== model)
          .map((r) => {
            const omit = new Set(ids(r));
            return matches.filter((m) => outside(m, omit));
          }),
      ),
    };
  }),
);
if (models.length > 1) {
  const [leader, second] = models;
  const record = modelRecord(matches, ids(leader), ids(second));
  console.log(leader.name, "against", second.name, record);
}
console.log("Draws by ending");
const endings = new Map();
for (const m of matches)
  if (m.outcome === "draw")
    endings.set(m.reason, 1 + (endings.get(m.reason) ?? 0));
console.table(Object.fromEntries(endings));
