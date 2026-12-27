import { gzipSync } from "node:zlib";
export function simulate(game, pair, seed, poll, meter) {
  const { frames, failures, metrics } = game.play(
    pair,
    seed,
    true,
    poll,
    meter,
  );
  const { tick, outcome, reason } = frames.at(-1);
  return {
    tick,
    outcome,
    reason,
    failures,
    metrics,
    blob: gzipSync(JSON.stringify(frames), { level: 1 }),
  };
}
