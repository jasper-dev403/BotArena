// Count completed interpreter work across the entire pool. The host scheduler
// can wait between turns but never changes the decision watchdog.
export function createTuner(max, now = performance.now(), windowMs = 20000) {
  const gate = new Int32Array(new SharedArrayBuffer(8));
  const sizes = [...new Set([8, 12, 16, 4].map((n) => Math.min(n, max)))];
  let started = now,
    stage = 0,
    best = 0,
    leader = sizes[0],
    rate = 0,
    held = false,
    previous = 0,
    tail = false,
    slow = 0;
  function allow(n) {
    Atomics.store(gate, 0, n);
    Atomics.notify(gate, 0);
  }
  allow(leader);
  return {
    gate,
    hold(value, time = performance.now()) {
      if (value === held) return;
      held = value;
      if (held) previous = Atomics.load(gate, 0);
      allow(held ? 0 : tail ? max : previous);
      Atomics.exchange(gate, 1, 0);
      started = time;
      rate = 0;
    },
    sample(time = performance.now()) {
      if (held || tail || time - started < windowMs) return;
      const decisions = Atomics.exchange(gate, 1, 0);
      rate = Math.round((decisions * 1000) / (time - started));
      started = time;
      if (rate < 50) return; // Baseline-only traffic gives no useful interpreter signal.
      const current = Atomics.load(gate, 0);
      if (stage < sizes.length) {
        if (rate > best * 1.05 || (current < leader && rate >= best * 0.97)) {
          leader = current;
          best = rate;
        }
        stage++;
        allow(sizes[stage] ?? leader);
      } else {
        // Re-probe after sustained slowdown, not a single unusual matchup.
        slow = rate < best * 0.65 ? slow + 1 : 0;
        if (slow >= 3) {
          slow = best = stage = 0;
          allow(sizes[0]);
        }
      }
    },
    drain() {
      tail = true;
      if (!held) allow(max);
    },
    label() {
      if (held) return "On hold · games kept in memory";
      return (
        (tail
          ? "Finishing remaining games"
          : "Adaptive · " +
            Atomics.load(gate, 0) +
            " parallel games" +
            (stage < sizes.length ? " · measuring" : "")) +
        (rate && !tail ? " · " + rate + " decisions/s" : "")
      );
    },
  };
}

export function waitForSlot(gate, index, heartbeat) {
  while (index >= Atomics.load(gate, 0)) {
    heartbeat();
    const allowed = Atomics.load(gate, 0);
    if (index >= allowed) Atomics.wait(gate, 0, allowed, 1000);
  }
}
