import { parentPort, workerData } from "node:worker_threads";
import { decisionMs } from "../src/games/snake/protocol.ts";

// Only the calling thread is charged for synchronous V8 execution.
export function threadMs() {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
}

// State 0 counts active calls (-1 for an exclusive retry). State 1 counts
// waiting retries. Stop admitting new calls until waiting retries drain.
const gate = workerData?.retryGate;
export function enter(exclusive) {
  if (!gate) return;
  if (exclusive) Atomics.add(gate, 1, 1);
  let last = performance.now();
  for (;;) {
    if (performance.now() - last > 1000) {
      parentPort?.postMessage({ waiting: true });
      last = performance.now();
    }
    const waiting = Atomics.load(gate, 1);
    if (!exclusive && waiting) {
      Atomics.wait(gate, 1, waiting, 500);
      continue;
    }
    const active = Atomics.load(gate, 0);
    if (active < 0 || (exclusive && active > 0)) {
      Atomics.wait(gate, 0, active, 500);
      continue;
    }
    if (
      Atomics.compareExchange(gate, 0, active, exclusive ? -1 : active + 1) ===
      active
    )
      break;
  }
  if (exclusive) Atomics.sub(gate, 1, 1);
}
export function leave(exclusive) {
  if (!gate) return;
  if (exclusive) {
    Atomics.store(gate, 0, 0);
    Atomics.notify(gate, 1);
  } else if (Atomics.sub(gate, 0, 1) !== 1) return;
  Atomics.notify(gate, 0);
}

export const watchdogMs = 6 * decisionMs;
export function attemptStatus(cpu, interrupted) {
  if (cpu >= decisionMs) return "timeout";
  return interrupted ? "stalled" : "ok";
}
