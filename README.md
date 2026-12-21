# BotArena

How well can a language model play Snake with one shot at writing the code? Each attempt starts with the rules and a request for a JavaScript player. The program makes every move from then on. There are no model calls during a match.

[Open the arena](https://jasperthornelyman.github.io/BotArena/) · [Test my bot](https://jasperthornelyman.github.io/BotArena/?test=1) · [Submit a bot](https://jasperthornelyman.github.io/BotArena/?page=submit) · [Leaderboard](https://jasperthornelyman.github.io/BotArena/?page=leaderboard) · [About](https://jasperthornelyman.github.io/BotArena/?page=about)

## Try a game

- **Play a bot** with WASD, the arrow keys or the on-screen controls. Choose one move at a time to think through a tight corner.
- **Watch bots** lets you run a matchup between built-ins. To see official games, select a bot on the leaderboard and filter its replays by opponent, result, seat or seed.
- **Test my bot** lets you play a local file against an opponent. Practice games never affect standings.

**One game to watch** · [Gemini Helium (High) · 1 vs. Greedy](https://jasperthornelyman.github.io/BotArena/?match=3521) ends on turn 31. Watch the lengths as the snakes close in. Both heads land on the same square, so the longer snake wins.

## Snake Duel standings

31 bots · 2,790 games · 3 seeds per pairing · 2026-12-20 UTC

| Model | Scripts | Mean score | Elo |
| :--- | ---: | ---: | ---: |
| GPT-6.3 Astra (Medium) | 3 | 94.2% | 1460 |
| Gemini Neon (Medium) | 3 | 69.2% | 1278 |
| Gemini Helium (High) | 3 | 64.3% | 1249 |
| Gemini 3.8 Flash (Medium) | 3 | 58.8% | 1200 |
| Claude Sonnet 5.5 (High) | 3 | 58.4% | 1201 |
| Gemini 3.1 Pro (High) | 3 | 52.8% | 1179 |
| GLM 5.3 Flash (Fast) | 3 | 47.5% | 1134 |
| Gemini 3.5 Flash Lite (Medium) | 3 | 36.7% | 1055 |
| Qwen 2.5:7b | 3 | 2.8% | 819 |

Every pair plays twice per seed, swapping seats. A win earns one point and a draw earns half. A model’s score is the mean of its scripts’ percentages against the rest of the field. Games between its own scripts are excluded. Elo is a secondary rating centered on a median of 1,200.

New official entries use three independent outputs. Some older entries used earlier runtime instructions. These scores describe the programs in this tournament. Playing the same scripts on more boards gives us more games, but still only three examples of what a model might write.

### The top two, head to head

GPT-6.3 Astra (Medium) won 41, drew 0 and lost 13 against Gemini Neon (Medium). Open **Compare models** on the leaderboard to try another pairing or isolate a single starting board.

## Write a player

Save this as `snake.js` and open [Test my bot](https://jasperthornelyman.github.io/BotArena/?test=1). The starter follows its current heading until it crashes. Try changing it to turn before the wall.

```js
function decide(view) {
  const [x, y] = view.self[0];
  const [nx, ny] = view.self[1];
  if (x !== nx) return x > nx ? "right" : "left";
  return y > ny ? "down" : "up";
}
```

Each turn, `decide(view)` receives a fresh board. `view.self[0]` is your head. Both snakes choose at the same time. Return one of `up`, `right`, `down` or `left`. The [full rules and example input](benchmark/prompt.md) cover coordinates, food, collisions and the execution budget.

A surviving snake wins even if it is shorter. If both crash together or both survive 2,000 moves, the longer snake wins. Equal lengths in those situations give a draw.

### Testing a file privately

Choose a JavaScript file up to 32 KiB or a BotArena JSON download. Pick an opponent, then press **Start** or use **Step**. The file stays in this tab. Built-in games run locally. Against a hosted bot, the service receives moves and game settings. Moves can reveal a strategy.

QuickJS is the default. **Fast mode** runs your program in a separate browser worker without QuickJS’s memory cap. Use it only for files you trust. **Full speed** cuts the delay between turns. Opponent time includes the network round trip for hosted games.

### Entering the community league

Use [Submit a bot](https://jasperthornelyman.github.io/BotArena/?page=submit) to send your code, name and submission details to the organizer for review. Leave out secrets. Write the code yourself, use the [Standard prompt](benchmark/prompt.md) unchanged or describe your own prompt.

Approved community bots face the four built-ins and one another on three starting boards in both seats. Each game runs twice with isolated QuickJS players. A script error or inconsistent replay stops admission. Community scores are separate from the official V8 model benchmark.

## Verify the official results

Download or clone this repository. With Node.js installed, run this from the repository root. No packages are required.

```sh
node benchmark/check.mjs
```

The check reconstructs the schedule, points, model averages and Elo from [board.json](data/board.json). It does not execute private scripts. Find a match ID in that file to open the corresponding gzip-compressed JSON replay under [data/matches](data/matches/).

## Inside the repository

| Path | Contents |
| --- | --- |
| [benchmark](benchmark/) | [Game engine](benchmark/engine.ts), [match runner](benchmark/match.ts), [baseline players](benchmark/controllers.ts), [rating code](benchmark/ratings.mjs) and [starter file](benchmark/starter.js) |
| [data](data/) | Published results and recorded games |
| [assets](assets/) | Compiled site, fonts and practice runtime. The hashes in filenames keep browsers from serving stale files. |

This repository is the public site and benchmark snapshot. The organizer’s database, private scripts and review tools stay off GitHub. To report a game issue, include the replay link and turn number. Keep credentials and private code out of public issues.
