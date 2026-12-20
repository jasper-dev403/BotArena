// One simultaneous Elo update per seed. A larger roster adds opponents,
// not a larger maximum rating swing. No database writes or timing inputs.
function ratings(matches) {
  const rounds = new Map(),
    elo = new Map();
  for (const m of matches) {
    if (!rounds.has(m.seed)) rounds.set(m.seed, []);
    rounds.get(m.seed).push(m);
    elo.set(m.a, 1200);
    elo.set(m.b, 1200);
  }
  for (const seed of [...rounds.keys()].sort((a, b) => a - b)) {
    const errors = new Map();
    function record(id, error) {
      const row = errors.get(id) ?? { sum: 0, n: 0 };
      row.sum += error;
      row.n++;
      errors.set(id, row);
    }
    const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    for (const { a, b, outcome } of rounds
      .get(seed)
      .sort((x, y) => compare(x.a, y.a) || compare(x.b, y.b))) {
      const actual = outcome === "draw" ? 0.5 : Number(outcome === "player1");
      const error = actual - 1 / (1 + 10 ** ((elo.get(b) - elo.get(a)) / 400));
      record(a, error);
      record(b, -error);
    }
    for (const [id, { sum, n }] of errors)
      elo.set(id, elo.get(id) + (400 * sum) / n);
  }
  return elo;
}

function center(rows) {
  if (!rows.length) return [];
  const values = rows.map((r) => r.elo).sort((a, b) => a - b);
  const median =
    (values[Math.floor((values.length - 1) / 2)] +
      values[Math.floor(values.length / 2)]) /
    2;
  return rows.map((r) => ({
    ...r,
    elo:
      1200 + Math.sign(r.elo - median) * Math.round(Math.abs(r.elo - median)),
  }));
}

export function ratedBoard(standings, models, matches) {
  const all = ratings(matches);
  const group = new Map(
    models.flatMap((model, i) => model.scripts.map((s) => [s.id, i])),
  );
  const outside = ratings(
    matches.filter(
      ({ a, b }) => !group.has(a) || group.get(a) !== group.get(b),
    ),
  );
  return {
    standings: center(
      standings.map((row) => ({ ...row, elo: all.get(row.id) ?? 1200 })),
    ),
    models: center(
      models.map((row) => ({
        ...row,
        elo:
          row.scripts.reduce((sum, s) => sum + outside.get(s.id), 0) /
          row.scripts.length,
      })),
    ),
  };
}
