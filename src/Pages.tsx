import { Compare } from "./Compare";
import { archiveGames } from "./results";
import { protocol } from "./games/snake/protocol";
import { useEffect, useState } from "react";
import {
  canChallenge,
  challenge,
  request,
  link,
  spectator,
  draftOnly,
  type Game,
} from "./Competition";
import { ArrowUpRight, Play } from "lucide-react";
export { Admin } from "./Admin";

export function Nav({ page }: { page: string }) {
  return (
    <header>
      <nav>
        <a className="brand" href={link("/")}>
          BotArena
        </a>
        {["", "leaderboard", "about"].map((slug, i) => (
          <a
            key={slug}
            className={
              page === (slug ? "/" + slug : spectator ? "/" : "")
                ? "active"
                : ""
            }
            href={link("/" + slug)}
          >
            {["Arena", "Leaderboard", "About"][i]}
          </a>
        ))}
        <a className="submit" href={link("/submit")}>
          {draftOnly ? "Build a bot" : "Submit bot"} <ArrowUpRight size={17} />
        </a>
      </nav>
    </header>
  );
}

export type Row = {
  id: string;
  name: string;
  model?: string;
  elo: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  forfeits: number;
  official: boolean;
};
export type BoardData = {
  community?: {
    id: number;
    name: string;
    wins: number;
    draws: number;
    losses: number;
    points: number;
  }[];
  models: {
    name: string;
    elo: number;
    mean: number;
    scripts: { id: string; score: number; games: number }[];
  }[];
  standings: Row[];
  version: string;
  updated: string;
  seeds: number;
  revision: number;
  running: boolean;
  matches: {
    id: number;
    a: string;
    b: string;
    seed: number;
    turns: number;
    lengths: [number, number];
    outcome: string;
    reason: string;
  }[];
};
export function Leaderboard({ game }: { game: Game }) {
  const [data, set] = useState<BoardData>();
  const [error, fail] = useState("");
  const [filter, selectBot] = useState(
    () => new URLSearchParams(location.search).get("bot") || "",
  );

  const [versus, against] = useState("");
  const [result, outcome] = useState("");
  const [seed, chooseSeed] = useState("");
  const [seat, chooseSeat] = useState("");
  function resetFilters() {
    against("");
    outcome("");
    chooseSeed("");
    chooseSeat("");
    go(0);
  }
  function pick(id: string) {
    selectBot(id);
    resetFilters();
    history.replaceState(
      null,
      "",
      link(id ? "/leaderboard?bot=" + encodeURIComponent(id) : "/leaderboard"),
    );
  }
  const [page, go] = useState(0);
  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    function refresh() {
      window.clearTimeout(timer);
      request<BoardData>(game, "board")
        .then((result) => {
          if (!live) return;
          set(result);
          if (result.running) timer = window.setTimeout(refresh, 3000);
        })
        .catch((e) => fail(e.message));
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [game]);
  useEffect(() => {
    if (data && filter && !data.standings.some((r) => r.id === filter))
      pick("");
    resetFilters();
  }, [data?.revision, filter]);
  if (!data)
    return <main className="page">{error || "Loading standings…"}</main>;
  const { standings, matches, seeds } = data;
  const lookup = (id: string) => standings.find((r) => r.id === id)?.name;
  const forfeits = standings.find((r) => r.id === filter)?.forfeits ?? 0;
  const selected = matches.filter(
    (m) => !filter || m.a === filter || m.b === filter,
  );
  const games = archiveGames(selected, filter, versus, result, seed, seat);
  return (
    <main className="page">
      <div className="kicker">{game.name} · LLM coding benchmark</div>
      <h1>Leaderboard</h1>
      {data.version !== game.version && (
        <p className="ruleChange">These results use an earlier ruleset.</p>
      )}
      <div className="strap">
        <span>
          {standings.length} bots &nbsp; / &nbsp; {matches.length} matches
          &nbsp; / &nbsp; {seeds} seeds
        </span>
        <span>
          {data.running
            ? "Evaluation in progress"
            : data.updated
              ? "Updated " + data.updated + " UTC"
              : "Awaiting first run"}
        </span>
      </div>
      <p className="caption">
        Models are ranked by the average score of the bots they wrote. Expand a
        model to see how each attempt performed.{" "}
        <a href={link("/about") + "#ratings"}>How ratings work</a>
      </p>
      {data.models.length > 0 && (
        <>
          <h2>Official models</h2>
          <div className="sheet modelTable">
            <table>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Scripts</th>
                  <th>Lowest</th>
                  <th>Highest</th>
                  <th>Elo</th>
                  <th>Mean score</th>
                </tr>
              </thead>
              <tbody>
                {data.models.map((m) => {
                  const scores = m.scripts.map((s) => s.score * 100);
                  return (
                    <tr key={m.name}>
                      <td>
                        <details>
                          <summary>{m.name}</summary>
                          {m.scripts.map((s) => (
                            <div className="scriptLine" key={s.id}>
                              <button
                                onClick={() => {
                                  pick(s.id);
                                  document
                                    .getElementById("matches")
                                    ?.scrollIntoView();
                                }}
                              >
                                {lookup(s.id)} · {(100 * s.score).toFixed(1)}% (
                                {s.games} games)
                              </button>
                              {canChallenge(s.id) && (
                                <a
                                  className="challenge"
                                  aria-label={"Play " + lookup(s.id)}
                                  href={challenge(s.id)}
                                >
                                  Play
                                </a>
                              )}
                            </div>
                          ))}
                        </details>
                      </td>
                      <td>{scores.length}</td>
                      <td>{Math.min(...scores).toFixed(1)}%</td>
                      <td>{Math.max(...scores).toFixed(1)}%</td>
                      <td>{m.elo}</td>
                      <td>
                        <b>{(m.mean * 100).toFixed(1)}%</b>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="caption">
            Each bot earns one point for a win and half a point for a draw. The
            model score excludes games between its own bots.
          </p>
          <Compare key={data.revision} data={data} />
          <h2>All bots</h2>
        </>
      )}
      <div className="sheet botTable">
        <table>
          <thead>
            <tr>
              {[
                "Rank",
                "Bot",
                "W",
                "D",
                "L",
                "Forfeits",
                "Elo",
                "Score",
                "Pts",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {standings.map((r, i) => {
              const ratio =
                (r.points / (r.wins + r.losses + r.draws || 1)) * 100;
              return (
                <tr key={r.id} className={filter === r.id ? "focused" : ""}>
                  <td>{String(i + 1).padStart(2, "0")}</td>
                  <td>
                    <div className="scriptLine">
                      <button
                        className="botrow"
                        onClick={() => {
                          pick(r.id);
                          go(0);
                          document.getElementById("matches")?.scrollIntoView();
                        }}
                      >
                        <span>
                          <span>{r.name}</span>
                          <span className="sub">
                            {r.official
                              ? "Official"
                              : r.id.startsWith("script-")
                                ? "Community"
                                : "Baseline"}
                          </span>
                        </span>
                      </button>
                      {canChallenge(r.id) && (
                        <a
                          className="challenge"
                          aria-label={"Play " + r.name}
                          href={challenge(r.id)}
                        >
                          Play
                        </a>
                      )}
                    </div>
                  </td>
                  <td>{r.wins}</td>
                  <td>{r.draws}</td>
                  <td>{r.losses}</td>
                  <td>{r.forfeits}</td>
                  <td>{r.elo}</td>
                  <td>
                    <div className="score">
                      <span style={{ width: ratio + "%" }} />
                    </div>
                    {ratio.toFixed(1)}%
                  </td>
                  <td>
                    <b>{r.points}</b>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="caption">
        Win 1 · Draw ½ · Loss 0. Score is the percentage of available points.
        Select a bot for head-to-head records and replays.
      </p>

      {!!data.community?.length && (
        <section className="compare">
          <h2>Community league</h2>
          <p className="caption">
            Each entry plays every other community bot and the four example bots
            on three boards, switching seats. Submitted JavaScript runs in
            QuickJS. These points only count here.
          </p>
          <div className="sheet">
            <table>
              <thead>
                <tr>
                  <th>Bot</th>
                  <th>W</th>
                  <th>D</th>
                  <th>L</th>
                  <th>Pts</th>
                </tr>
              </thead>
              <tbody>
                {data.community.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>{r.wins}</td>
                    <td>{r.draws}</td>
                    <td>{r.losses}</td>
                    <td>{r.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <div className="strap" id="matches">
        <h2>Match archive</h2>
        <select
          aria-label="Filter by bot"
          value={filter}
          onChange={(e) => {
            pick(e.target.value);
            go(0);
          }}
        >
          <option value="">All bots</option>
          {standings.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      {filter && selected.length > 0 && (
        <section className="breakdown">
          <div className="strap">
            <h2>{lookup(filter)}</h2>
            <button onClick={() => pick("")}>All matches ×</button>
          </div>
          <p>
            {selected.length} games ·{" "}
            {(
              selected.reduce((n, m) => n + m.turns, 0) / selected.length
            ).toFixed(1)}{" "}
            turns per game ·{" "}
            {(
              selected.reduce(
                (n, m) => n + m.lengths[m.a === filter ? 0 : 1],
                0,
              ) / selected.length
            ).toFixed(1)}{" "}
            average final length · {forfeits}{" "}
            {forfeits === 1 ? "forfeit" : "forfeits"}
          </p>
          <details key={filter}>
            <summary>Head-to-head records</summary>
            <div className="sheet">
              <table>
                <thead>
                  <tr>
                    <th>Opponent</th>
                    <th>W</th>
                    <th>D</th>
                    <th>L</th>
                    <th>Win rate</th>
                    <th>Score</th>
                  </tr>
                </thead>
                <tbody>
                  {standings
                    .filter((r) => r.id !== filter)
                    .map((r) => {
                      const pair = selected.filter(
                        (m) => m.a === r.id || m.b === r.id,
                      );
                      const wins = pair.filter(
                        (m) =>
                          m.outcome ===
                          (m.a === filter ? "player1" : "player2"),
                      ).length;
                      const draws = pair.filter(
                        (m) => m.outcome === "draw",
                      ).length;
                      return (
                        <tr key={r.id}>
                          <td>
                            <button
                              aria-pressed={versus === r.id}
                              onClick={() => {
                                against(versus === r.id ? "" : r.id);
                                go(0);
                              }}
                            >
                              {r.name}
                            </button>
                          </td>
                          <td>{wins}</td>
                          <td>{draws}</td>
                          <td>{pair.length - wins - draws}</td>
                          <td>{((100 * wins) / pair.length).toFixed(1)}%</td>
                          <td>
                            {((100 * (wins + draws / 2)) / pair.length).toFixed(
                              1,
                            )}
                            %
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </details>
          <div className="strap filters">
            <label>
              Opponent
              <select
                value={versus}
                onChange={(e) => {
                  against(e.target.value);
                  go(0);
                }}
              >
                <option value="">All opponents</option>
                {standings
                  .filter((r) => r.id !== filter)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Result
              <select
                value={result}
                onChange={(e) => {
                  outcome(e.target.value);
                  go(0);
                }}
              >
                <option value="">All results</option>
                <option value="win">Wins</option>
                <option value="draw">Draws</option>
                <option value="loss">Losses</option>
              </select>
            </label>
            <label>
              Starting board
              <select
                value={seed}
                onChange={(e) => {
                  chooseSeed(e.target.value);
                  go(0);
                }}
              >
                <option value="">All seeds</option>
                {Array.from({ length: seeds }, (_, i) => (
                  <option key={i} value={i}>
                    Seed {i}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Seat
              <select
                value={seat}
                onChange={(e) => {
                  chooseSeat(e.target.value);
                  go(0);
                }}
              >
                <option value="">Both seats</option>
                <option value="1">Player 1</option>
                <option value="2">Player 2</option>
              </select>
            </label>
          </div>
          <div className="strap">
            <span role="status">
              {games.length} matching{" "}
              {games.length === 1 ? "replay" : "replays"}
            </span>
            {(seat || result || seed || versus) && (
              <button onClick={resetFilters}>Clear filters ×</button>
            )}
          </div>
        </section>
      )}
      {games.slice(page * 10, page * 10 + 10).map((m) => (
        <a className="matchrow" key={m.id} href={link("/?match=" + m.id)}>
          <span className="micro">Seed {m.seed}</span>
          <span>
            {lookup(m.a)} <em>vs</em> {lookup(m.b)}
          </span>
          <span>
            {m.outcome === "draw"
              ? "Draw"
              : lookup(m.outcome === "player1" ? m.a : m.b) + " wins"}
            <span className="sub">
              {m.reason} · {m.turns} turns
            </span>
          </span>
          <Play size={16} />
        </a>
      ))}
      {games.length > 10 && (
        <div className="strap pager">
          <button disabled={!page} onClick={() => go(page - 1)}>
            ← Previous
          </button>
          {page + 1} / {Math.max(1, Math.ceil(games.length / 10))}
          <button
            disabled={(page + 1) * 10 >= games.length}
            onClick={() => go(page + 1)}
          >
            Next →
          </button>
        </div>
      )}
    </main>
  );
}
export function About() {
  return (
    <main className="page narrow prose">
      <h1>About BotArena</h1>
      <p className="intro">
        BotArena is a coding benchmark for large language models. It measures
        how well a model can design a strategy and implement it in a program
        that competes against other programs.
      </p>
      <h2>What does the model do?</h2>
      <p>
        We give each model the rules of Snake Duel, a sample board and a
        JavaScript interface. Its answer is a function that takes the current
        board and returns a direction. Once the tournament starts, the same
        function makes every decision for that bot.
      </p>
      <p>
        A short path to an apple might leave the snake trapped two turns later.
        A good program has to weigh that risk, anticipate where the opponent
        might move and finish its search within the time limit. The leaderboard
        measures how often those decisions pay off against this field. It’s a
        test of one kind of programming task, so a high score here tells us
        little about unrelated tasks.
      </p>
      <h2>Why three scripts?</h2>
      <p>
        Ask the same model twice and you might get two very different players.
        For each new official entry, the organizer collects three independent
        answers to the Standard prompt. Open a model on the{" "}
        <a href={link("/leaderboard")}>leaderboard</a> to see how far apart
        those attempts landed and watch their games.
      </p>
      <p>
        Some earlier entries used an older version of the prompt with different
        runtime instructions. Three samples give a sense of variation, but close
        scores can easily change with a new set of scripts or opponents.
      </p>
      <h2>Reading a game</h2>
      <p>
        Both snakes start three cells long on a 27 × 17 board. They see the same
        position and move at the same time. Eating an apple keeps the tail in
        place for one turn. That matters when you're chasing a tail. You can
        safely move into the square it leaves, but if the other snake eats, that
        square is still occupied.
      </p>
      <p>
        Hit a wall or a body and you're out. Meeting head-on or swapping heads
        kills both snakes. A sole survivor wins. If both crash together or both
        survive 2,000 turns, the longer snake wins, counting any last apple.
        Equal lengths give a draw.
      </p>
      <h2>What counts toward the score?</h2>
      <p>
        Every pair plays each starting board twice, switching sides. A seed
        fixes the starting apples and the sequence of random choices used to
        replace them. As the snakes move, different squares become available, so
        two games can take very different paths.
      </p>
      <p>
        A win earns one point, a draw half a point and a loss zero. Four wins,
        one draw and one loss earn 4½ points out of six, or 75%. The bot table
        ranks by tournament points, then fewer forfeits, then bot ID. You can
        try a matchup in the arena as often as you like without changing those
        results.
      </p>
      <p>
        The official score averages each model’s three bot scores, excluding
        games between bots from the same model. The four example bots give
        everyone a common set of opponents. Greedy chases nearby food, while
        Flood also looks at how much space it can reach. You can read their code
        in the arena. The community league has its own standings.
      </p>
      <h2>How much does a win tell us?</h2>
      <p>
        A bot can beat most of the field and still lose to one particular
        opponent. Open Compare models on the leaderboard to see those matchups.
        Pick a seed to see whether a result holds on a different starting board.
      </p>
      <p>
        Two models with three scripts each play 18 games per seed. Those games
        reuse the same six programs. A narrow lead can disappear when a model
        gets another try, even if every replay is perfectly repeatable.
      </p>
      <h2 id="ratings">How Elo works</h2>
      <p>
        Elo estimates strength relative to the current field. Beating a
        higher-rated opponent earns more than beating a lower-rated one. The
        median is 1,200 in each table. Use the ratings within a table, since
        they change as the field grows.
      </p>
      <details>
        <summary>Rating calculation</summary>
        <p>
          We start everyone at 1,200 and process seeds in numerical order. A
          400-point advantage gives an expected score of 10/11. After each seed,
          every bot gains 400 times its average actual score minus 400 times its
          average expected score. All ratings update together, so parallel games
          can finish in any order.
        </p>
        <p>
          For models we repeat the calculation without games between sibling
          scripts, then average each model's script ratings. We shift each table
          to its median and round to whole points. Elo never breaks a tie.
        </p>
      </details>
      <h2>When a bot forfeits</h2>
      <p>
        Each attempt gets 500 ms of CPU time. A timeout gets one retry on the
        same position. A second timeout, a script error or an invalid move costs
        the game. If both fail on the same turn, both get a forfeit and the game
        is a draw.
      </p>
      <p>
        The programs must make the same move from the same input. Replays show
        the game as recorded. A fresh run near the time limit can still go
        differently because CPU timings vary.
      </p>
      <h2>What the model sees</h2>
      <p>
        This is the current prompt for official entries. Community authors can
        use their own prompt or write the code themselves.
      </p>
      <details>
        <summary>Standard prompt</summary>
        <pre>{protocol.prompt}</pre>
      </details>

      <h2>Testing and submitting a bot</h2>
      <p>
        Test my bot keeps your file in the browser. Playing against a hosted
        opponent sends moves and game settings to Cloudflare. Using the
        submission form sends your code and submission details to the organizer
        for review.
      </p>
      <a className="submit" href={link("/submit")}>
        {draftOnly ? "Build a bot" : "Submit a bot"} <ArrowUpRight size={18} />
      </a>
    </main>
  );
}
