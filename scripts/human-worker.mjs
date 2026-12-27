import { guest } from "./guest.mjs";
import { humanMatch } from "../src/games/snake/match.ts";
let game, bot;
process.on("message", ({ source, seed, direction }) => {
  if (!game) {
    bot = guest(source);
    game = humanMatch(seed, bot.choose);
  }
  const frame = game.move(direction);
  if (bot.failure()) process.exit(1);
  process.send(frame);
});
