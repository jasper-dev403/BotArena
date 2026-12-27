import { runtimeVersion } from "./runtime.mjs";
import { positionKey } from "./position-cache.mjs";
import {
  threadMs,
  enter,
  leave,
  attemptStatus,
  watchdogMs,
} from "./decision-budget.mjs";
import { decisionTimeout, heapMiB } from "../src/games/snake/protocol.ts";
import { parse } from "acorn";

const legal = ["up", "down", "left", "right"];
if (
  process.versions.node !== runtimeVersion ||
  typeof process.threadCpuUsage !== "function"
)
  throw Error("Run npm run setup, then use the npm scripts to start BotArena.");
const { default: ivm } =
  await import("../runtime/node_modules/isolated-vm/isolated-vm.js");
// Pinned runtime for local owner-reviewed programs. No callbacks into Node.
export function guest(source) {
  let play, iso, abort, keyFor;
  const recent = new Map();
  const stats = { cpuMax: 0, retries: 0, stalls: 0, cached: 0 };
  function initialize() {
    try {
      // Check that source is a complete strict script before embedding it.
      const program = parse('"use strict";\n' + source, { ecmaVersion: 2024 });
      keyFor = positionKey(program);
    } catch {
      throw Error("Script error");
    }
    iso = new ivm.Isolate({ memoryLimit: heapMiB });
    const ctx = iso.createContextSync();
    play = ctx.evalSync(
      `(()=>{
 "use strict";
 for(const key of ["Date","Atomics","SharedArrayBuffer","WebAssembly","WeakRef","FinalizationRegistry","Intl","eval","Function"])delete globalThis[key];
 delete Math.random;
 delete (function(){}).constructor.prototype.constructor;
 const parseView=JSON.parse;
 const play=input=>{
 ${source}
 ;return decide(input);
 };
 return text=>{
 let move;
 try{move=play(parseView(text))}catch{return null}
 return typeof move==="string" && move.length<=5 ? move : false;
 };
 })()`,
      { reference: true, timeout: watchdogMs },
    );
  }
  return {
    stats,
    choose(view) {
      const key = keyFor?.(view);
      if (key !== undefined && recent.has(key)) {
        stats.cached++;
        return recent.get(key);
      }
      const input = JSON.stringify(view);
      let retry = false,
        recovering = false;
      for (;;) {
        const exclusive = retry || recovering;
        enter(exclusive);
        let value, status;
        try {
          if (!play) initialize();
          const start = threadMs();
          let interrupted = false;
          try {
            value = play.applySync(undefined, [input], {
              timeout: recovering ? 10000 : watchdogMs,
            });
          } catch (e) {
            if (e.message !== "Script execution timed out.") throw e;
            interrupted = true;
          }
          const cpu = threadMs() - start;
          stats.cpuMax = Math.max(stats.cpuMax, cpu);
          status = attemptStatus(cpu, interrupted);
        } catch (e) {
          if (e.message === "Script error" || e.name === "SyntaxError")
            throw Error("Script error");
          abort = Error("V8 or CPU clock failed. No score saved. " + e.message);
          throw abort;
        } finally {
          leave(exclusive);
        }
        if (status === "stalled" && recovering) {
          abort = Error(
            "Worker stalled before using its CPU allowance. Resume with fewer workers. No score saved.",
          );
          throw abort;
        }
        if (status !== "ok") {
          if (status === "timeout") {
            if (retry) throw Error(decisionTimeout);
            stats.retries++;
            retry = true;
            recovering = false;
          } else {
            // Infrastructure interruption: restart this attempt alone, without consuming a CPU strike.
            stats.stalls++;
            recovering = true;
          }
          play = undefined;
          if (!iso.isDisposed) iso.dispose();
          continue;
        }
        if (value === null) throw Error("Script error");
        if (!legal.includes(value)) throw Error("Invalid direction");
        if (key !== undefined && !retry && !recovering) {
          if (recent.size >= 256) recent.delete(recent.keys().next().value);
          recent.set(key, value);
        }
        return value;
      }
    },
    heap: () =>
      iso && !iso.isDisposed ? iso.getHeapStatisticsSync().used_heap_size : 0,
    failure: () => abort,
    close() {
      if (iso && !iso.isDisposed) iso.dispose();
    },
  };
}
