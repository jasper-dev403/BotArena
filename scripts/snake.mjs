import { readFileSync } from "node:fs";
import { controllers } from "../src/games/snake/controllers.ts";
import { runMatch } from "../src/games/snake/match.ts";
import { protocol } from "../src/games/snake/protocol.ts";
import { guest } from "./guest.mjs";

const source = readFileSync(
  new URL("../src/games/snake/controllers.ts", import.meta.url),
  "utf8",
);
export function createSnake(rules, makeGuest) {
  return {
    ...rules,
    builtins: controllers.map(({ id, name, choose }) => ({
      id,
      name,
      source,
      choose,
    })),
    play(pair, seed, measure = false, poll, meter) {
      const guests = [];
      try {
        const decisions = pair.map((bot) => {
          if (bot.choose) return bot.choose;
          const script = makeGuest(bot.source);
          guests.push({ script, bot });
          return script.choose;
        });
        if (!measure) return runMatch(decisions, seed);
        const seats = decisions.map(() => ({
          count: 0,
          sum: 0,
          max: 0,
          hist: {},
          heap: 0,
        }));
        const start = performance.now();
        const result = runMatch(
          decisions.map((choose, i) => (...args) => {
            const t = performance.now();
            try {
              return choose(...args);
            } finally {
              const d = performance.now() - t,
                r = seats[i],
                us = Math.round(d * 1000);
              meter?.(1);
              r.sum += d;
              r.count++;
              r.max = Math.max(r.max, d);
              r.hist[us] = (r.hist[us] ?? 0) + 1;
            }
          }),
          seed,
          poll,
        );
        const ms = performance.now() - start;
        let j = 0;
        for (const [i, bot] of pair.entries())
          if (!bot.choose) {
            const { script } = guests[j++];
            Object.assign(seats[i], script.stats, { heap: script.heap() });
          }
        return {
          ...result,
          metrics: {
            engine: "v8",
            budget: "thread-cpu-1",
            seats,
            ms,
            lengths: result.frames.at(-1).snakes.map((s) => s.length),
          },
        };
      } finally {
        for (const { script } of guests) script.close();
        // runMatch treats an invalid move as a forfeit. Infrastructure failures must escape that path.
        for (const { script, bot } of guests) {
          const failure = script.failure?.();
          if (failure)
            throw Error(
              (bot.name ?? bot.id ?? "Controller") +
                " (seed " +
                seed +
                "). " +
                failure.message,
            );
        }
      }
    },
  };
}
export const snake = createSnake(protocol, guest);
