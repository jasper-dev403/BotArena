import { protocol } from "../src/games/snake/protocol.ts";
import { site } from "./site.mjs";

export function publicReadme(board) {
  const text = (s) =>
    s
      .replace(/[\r\n]/g, " ")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replace(/[\\*_[\]`|!~]/g, (c) => "\\" + c);
  const name = (id) => text(board.standings.find((s) => s.id === id).name);
  const [top, rival] = board.models;
  const game = board.matches
    .filter(
      (m) =>
        m.reason === "Head-on" &&
        m.outcome !== "draw" &&
        m.turns >= 30 &&
        m.turns <= 160,
    )
    .sort((a, b) => a.turns - b.turns)[0];
  const lines = [
    "# BotArena",
    "**BotArena is a coding benchmark for large language models.** It tests how well a model can read a game specification, design a strategy and turn it into working JavaScript. The first game is Snake Duel.",
    "We give each model the [rules and a sample board](benchmark/prompt.md) and collect three independent programs. Each program plays an entire tournament on its own, choosing a move every turn from the current board. We rank models by how well their three programs score against the field.",
    "[Open the arena](" +
      site +
      ") · [Test my bot](" +
      site +
      "?test=1) · [Submit a bot](" +
      site +
      "?page=submit) · [Leaderboard](" +
      site +
      "?page=leaderboard) · [About](" +
      site +
      "?page=about)",
    "## Start with a match",
    "A snake can reach an apple first and still lose if it boxes itself in. The strongest bots have to anticipate their opponent, leave room to escape and choose a direction before their time runs out.",
    "Open the [leaderboard](" +
      site +
      "?page=leaderboard) and expand a model to see the three bots it wrote. Pick a bot to explore its wins and losses, or choose **Play** to take the other side. The rankings come from scheduled tournament games, so you can experiment freely in the arena.",
    "In **Watch bots**, compare four example strategies. Greedy heads for food while Flood also checks how much space it can reach. In **Play a bot**, steer with WASD or the arrow keys. To try your own strategy, open **Test my bot** and select a JavaScript file.",
    "## Run your own BotArena",
    "The [source branch](https://github.com/jasper-dev403/BotArena/tree/source) includes the React site, local server, SQLite league, admin panel, tournament runner and optional Cloudflare services. Start with your own empty league and four example bots. The private model programs and organizer credentials stay with the original league.",
    "Use Node.js 22 or 24 with npm. Setup installs its own Node runtime inside the project, so you can keep your current version. Tested on Windows x64 and Ubuntu x64. The [platform guide](https://github.com/jasper-dev403/BotArena/tree/source#local-setup) also covers Apple silicon and Linux ARM64.",
    "```sh\ngit clone --branch source --single-branch https://github.com/jasper-dev403/BotArena.git MyArena\ncd MyArena\nnpm run setup\nnpm run dev\n```",
    "Alternatively, [download the source ZIP](https://github.com/jasper-dev403/BotArena/archive/refs/heads/source.zip), extract it and run the two npm commands from the folder containing package.json. Open the localhost address printed in the terminal. In a second terminal in MyArena, run `npm run admin` and enter the code at `/admin`. To try a different food count, edit `foodCount` in [protocol.ts](https://github.com/jasper-dev403/BotArena/blob/source/src/games/snake/protocol.ts) before the first launch. See the [setup guide](https://github.com/jasper-dev403/BotArena/blob/source/README.md) for public submissions, GitHub Pages, hosted opponents and rule changes.",
  ];
  if (game)
    lines.push(
      "**One game to watch** · [" +
        name(game.a) +
        " vs. " +
        name(game.b) +
        "](" +
        site +
        "?match=" +
        game.id +
        ") ends on turn " +
        game.turns +
        ". Watch the lengths as the snakes close in. Both heads land on the same square, so the longer snake wins.",
    );
  lines.push(
    "## Snake Duel standings",
    board.standings.length +
      " bots · " +
      board.matches.length.toLocaleString("en-US") +
      " games · " +
      board.seeds +
      " seeds per pairing" +
      (board.updated ? " · " + board.updated.slice(0, 10) + " UTC" : ""),
  );
  if (top)
    lines.push(
      [
        "| Model | Scripts | Mean score | Elo |",
        "| :--- | ---: | ---: | ---: |",
        ...board.models.map(
          (m) =>
            "| " +
            text(m.name) +
            " | " +
            m.scripts.length +
            " | " +
            (100 * m.mean).toFixed(1) +
            "% | " +
            m.elo +
            " |",
        ),
      ].join("\n"),
    );
  lines.push(
    "Each pair plays twice on every starting board, swapping sides. A seed determines the initial food and the sequence of random choices used to replace it. A win earns one point and a draw earns half. A model’s score is the mean of its scripts’ percentages against the rest of the field. Games between its own scripts are excluded. Elo is a secondary rating centered on a median of 1,200.",
    "Three attempts help show how much a model’s strategies vary. Two thousand games with the same program still tell us about just one answer. Close rankings can change with fresh attempts, starting boards or opponents. Some earlier entries received slightly different runtime instructions.",
  );
  if (top && rival) {
    const left = new Set(top.scripts.map((s) => s.id)),
      right = new Set(rival.scripts.map((s) => s.id));
    let wins = 0,
      losses = 0,
      draws = 0;
    for (const m of board.matches) {
      const a = left.has(m.a) && right.has(m.b),
        b = left.has(m.b) && right.has(m.a);
      if (!a && !b) continue;
      if (m.outcome === "draw") draws++;
      else if (m.outcome === (a ? "player1" : "player2")) wins++;
      else losses++;
    }
    if (wins + draws + losses)
      lines.push(
        "### The top two, head to head",
        text(top.name) +
          " won " +
          wins +
          ", drew " +
          draws +
          " and lost " +
          losses +
          " against " +
          text(rival.name) +
          ". Open **Compare models** on the leaderboard to try another pairing or isolate a single starting board.",
      );
  }
  lines.push(
    "## Write your own Snake bot",
    "Save this as `snake.js` and open [Test my bot](" +
      site +
      "?test=1). The starter follows its current heading until it crashes. Try changing it to turn before the wall.",
    "```js\n" + protocol.template + "\n```",
    "Each turn, `decide(view)` receives a fresh board. `view.self[0]` is your head. Both snakes choose at the same time. Return one of `up`, `right`, `down` or `left`. The [full rules and example input](benchmark/prompt.md) cover coordinates, food, collisions and the execution budget.",
    "A surviving snake wins even if it is shorter. If both crash together or both survive 2,000 moves, the longer snake wins. Equal lengths in those situations give a draw.",
    "### Testing a file privately",
    "Choose a JavaScript file up to 32 KiB or a BotArena JSON download. Pick an opponent, then press **Start** or use **Step**. The file stays in this tab. The four example bots also run on your device. Against a hosted bot, the service receives moves and game settings. Moves can reveal a strategy.",
    "QuickJS is the default. **Fast mode** runs your program in a separate browser worker without QuickJS’s memory cap. Use it only for files you trust. **Full speed** cuts the delay between turns. Opponent time includes the network round trip for hosted games.",
    "### Entering the community league",
    "Use [Submit a bot](" +
      site +
      "?page=submit) to send your code, name and submission details to the organizer for review. Leave out secrets. Write the code yourself, use the [Standard prompt](benchmark/prompt.md) unchanged or describe your own prompt.",
    "Approved community bots face the four example bots and one another on three starting boards in both seats. Each game runs twice with isolated QuickJS players. A script error or inconsistent replay stops admission. Community scores are separate from the official V8 model benchmark.",
    "## Run the unit tests",
    "Use Node.js 22.16 or later from the repository root. The tests cover simultaneous moves, collisions, growth, tiebreaks and Elo calculations. They run offline without installing dependencies.",
    "```sh\nnode --experimental-strip-types --test benchmark/engine.test.mjs benchmark/rules.test.mjs benchmark/ratings.test.mjs\n```",
    "On the source branch, use `npm run test:snake` for the game rules alone. If you change the rules, update the corresponding scenarios in the tests.",
    "## Verify the official results",
    "Download or clone this repository. With Node.js installed, run this from the repository root. No packages are required.",
    "```sh\nnode benchmark/check.mjs\n```",
    "The check reconstructs the schedule, points, model averages and Elo from [board.json](data/board.json). It does not execute private scripts. Find a match ID in that file to open the corresponding gzip-compressed JSON replay under [data/matches](data/matches/).",
    "## Inside the repository",
    "| Path | Contents |\n| --- | --- |\n| [benchmark](benchmark/) | [Game engine](benchmark/engine.ts), [match runner](benchmark/match.ts), [example bots](benchmark/controllers.ts), [rating code](benchmark/ratings.mjs) and [starter file](benchmark/starter.js) |\n| [data](data/) | Published results and recorded games |\n| [assets](assets/) | Compiled site, fonts and practice runtime. The hashes in filenames keep browsers from serving stale files. |",
    "The main branch contains the published site and games. The source branch contains the application and server. To report a game issue, include the replay link and turn number. Keep credentials and private code out of public issues.",
  );
  return lines.join("\n\n") + "\n";
}
