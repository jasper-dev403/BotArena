// Timing affects dispatch only. Never skip a turn or change a decision budget.
export function prioritize(tasks, history) {
  const exact = new Map(),
    pairs = new Map();
  const key = (...args) => JSON.stringify(args);
  function add(map, k, ms) {
    const r = map.get(k) ?? { sum: 0, count: 0 };
    r.sum += ms;
    r.count++;
    map.set(k, r);
  }
  for (const { a, b, seed, ms } of history) {
    if (!Number.isFinite(ms) || ms <= 0) continue;
    exact.set(key(a, b, seed), ms);
    add(pairs, key(a, b), ms);
  }
  return Array.from(tasks, (task) => {
    const { a, b, seed } = task;
    const pair = pairs.get(key(a.id, b.id));
    // New applicants have no timing history. Keep script pairs ahead of baselines.
    const estimated = pair
      ? pair.sum / pair.count
      : 200 * (Number(!a.choose) + Number(!b.choose));
    const cost = exact.get(key(a.id, b.id, seed)) ?? estimated;
    return { ...task, cost };
  }).sort((a, b) => b.cost - a.cost);
}
