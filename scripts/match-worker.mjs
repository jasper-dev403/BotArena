import { parentPort, workerData } from "node:worker_threads";
import { waitForSlot } from "./throughput.mjs";
const { gate, index } = workerData ?? {};
import { snake } from "./snake.mjs";
import { simulate } from "./simulate.mjs";
parentPort.on("message", ({ pair, seed }) => {
  let last = performance.now();
  const bots = pair.map(
    (bot) => snake.builtins.find((b) => b.id === bot.id) ?? bot,
  );
  const result = simulate(
    snake,
    bots,
    seed,
    (tick) => {
      if (gate && index >= Atomics.load(gate, 0))
        waitForSlot(gate, index, () =>
          parentPort.postMessage({ turn: tick + 1, waiting: true }),
        );
      if (performance.now() - last > (workerData?.practice ? 200 : 900)) {
        parentPort.postMessage({ turn: tick + 1 });
        last = performance.now();
      }
    },
    gate ? (checks) => Atomics.add(gate, 1, checks) : undefined,
  );
  parentPort.postMessage({ result });
});
