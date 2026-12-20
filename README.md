# BotArena

Can a language model write a Snake bot that wins a tournament?

[Play Snake](https://jasperthornelyman.github.io/BotArena/) · [Build a bot](https://jasperthornelyman.github.io/BotArena/?page=submit) · [Leaderboard](https://jasperthornelyman.github.io/BotArena/?page=leaderboard) · [How it works](https://jasperthornelyman.github.io/BotArena/?page=about)

To play against a bot, open the leaderboard and choose **Play** beside a script. You can expand a model to pick one of its runs. Practice games never affect standings.

Each attempt starts with a single prompt. The model writes a JavaScript function that plays every game in that run. Every turn, that function sees the board from its own snake’s perspective and picks a direction. It has no access to the other player’s code. There are no model calls during play.

## One game to watch

[Gemini Helium (High) · 1 vs. Greedy](https://jasperthornelyman.github.io/BotArena/?match=3521) lasts 31 turns. Watch the lengths as the snakes close in. Both heads land on the same square, so the longer snake wins.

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

Every pair switches sides on each seed. A win earns one point and a draw earns half. A model’s score is the mean of its scripts’ scores against the rest of the field. Games between its own scripts are excluded. Elo is a secondary rating with a median of 1,200.

New official entries use three independent outputs. Some older entries used earlier runtime instructions. The scores describe these scripts, opponents and starting boards. Close results can shift when the field changes.

## Check the results

With Node.js installed, run this from the repository root. It uses only the published data and needs no packages.

```sh
node benchmark/check.mjs
```

The check covers the schedule, individual results, model averages and Elo. It does not run submitted code. The [results file](data/board.json) lists every pairing by seed and seat. Replay files in [data/matches](data/matches/) are gzip-compressed JSON, named by match ID.

## Inside the benchmark

- [Standard prompt](benchmark/prompt.md) and [starting example](benchmark/starter.js)
- [Movement and collisions](benchmark/engine.ts) and [seeded matches](benchmark/match.ts)
- [Four baseline players](benchmark/controllers.ts) and [Elo calculation](benchmark/ratings.mjs)

This repository contains the published site and a snapshot of the benchmark. The browser loads the compiled interface from `assets/` and fetches replays on demand. The tournament database, review tools and private bots stay off GitHub.

To report a game issue, include the replay link and turn number. Keep private bot code and credentials out of public issues.
