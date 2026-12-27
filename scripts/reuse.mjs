// A submitted program sees only its observation. Names and submission IDs
// never reach the guest. Reuse whole games only, never individual moves.
export function previousGames(db, game, old, bots, candidates) {
  if (game.id !== "snake" || !candidates.size || old.version !== game.version)
    return;
  const previous = JSON.parse(old.roster);
  const scripts = new Map(
    previous
      .filter((b) => b.id.startsWith("script-"))
      .map((b) => [b.source, b.id]),
  );
  const ids = new Map();
  let duplicate = false;
  for (const b of bots) {
    if (candidates.has(b.id)) {
      const same = scripts.get(b.source);
      if (same) {
        ids.set(b.id, same);
        duplicate = true;
      }
    } else {
      const prior = previous.find((p) => p.id === b.id);
      if (!prior || prior.source !== b.source) return;
      ids.set(b.id, b.id);
    }
  }
  if (!duplicate) return;
  const lookup =
    db.prepare(`SELECT m.turns AS tick,m.reason,m.outcome,m.failures,m.replay AS blob,t.metrics
 FROM fixtures f JOIN matches m ON m.id=f.match JOIN telemetry t ON t.match=m.id
 WHERE f.run=? AND m.seed=? AND m.a=? AND m.b=?`);
  return (a, b, seed) => {
    const left = ids.get(a.id),
      right = ids.get(b.id);
    if (!left || !right || left === right) return;
    const row = lookup.get(old.run, seed, left, right);
    if (!row?.metrics) return;
    return {
      ...row,
      failures: JSON.parse(row.failures),
      metrics: { ...JSON.parse(row.metrics), reused: true },
    };
  };
}
