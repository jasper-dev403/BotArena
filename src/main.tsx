import { Human } from "./Human";
import { turnLimit } from "./games/snake/protocol";
import { About, Leaderboard, Admin, Nav } from "./Pages";
import {
  canChallenge,
  challenge,
  inboxURL,
  type Library,
  link,
  spectator,
  Submission,
  request,
  Source,
  type Recording,
} from "./Competition";
import { useMemo, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  ChevronDown,
  Play,
  Pause,
  RotateCcw,
  Shuffle,
  StepForward,
  Dices,
} from "lucide-react";
import "@fontsource-variable/space-grotesk";

import "@fontsource/space-mono/latin-700.css";
import "./style.css";
import "./pages.css";
import { games } from "./games";

function Picker({
  label,
  options,
  value,
  set,
}: {
  label: string;
  options: string[];
  value: number;
  set: (v: number) => void;
}) {
  return (
    <label>
      <span>{label}</span>
      <select value={value} onChange={(e) => set(Number(e.target.value))}>
        {options.map((o, i) => (
          <option value={i} key={o}>
            {o}
          </option>
        ))}
      </select>
      <ChevronDown size={16} />
    </label>
  );
}
type Frame = ReturnType<(typeof games)[number]["simulate"]>[number];
function App() {
  const [index, choose] = useState(0),
    [players, pick] = useState<[number, number]>([0, 1]);
  const [playing, play] = useState(
    !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [frame, seek] = useState(0),
    [speed, rate] = useState(1);
  const params = new URLSearchParams(location.search);
  const [human, setHuman] = useState(
    () =>
      (params.has("play") || params.get("test") === "1") &&
      !params.has("match"),
  );
  const [fileMode, setFileMode] = useState(() => params.get("test") === "1");
  const requestedSeed = Number(params.get("seed") ?? 10);
  const duelSeed =
    Number.isInteger(requestedSeed) &&
    requestedSeed >= 0 &&
    requestedSeed <= 4294967295
      ? requestedSeed
      : 10;
  const [loading, setLoading] = useState(
    /^\d+$/.test(new URLSearchParams(location.search).get("match") ?? ""),
  );
  const [series, setSeries] = useState<number[]>([]);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const match = new URLSearchParams(location.search).get("match");
    if (match && /^\d+$/.test(match))
      request<Recording<Frame>>(games[0], "matches/" + match)
        .then((r) => {
          watch(r);
          request<{ matches: { id: number; a: string; b: string }[] }>(
            games[0],
            "board",
          )
            .then(({ matches }) => {
              const ids = r.players.map((p) => p.id);
              setSeries(
                matches
                  .filter((m) => ids.includes(m.a) && ids.includes(m.b))
                  .map((m) => m.id),
              );
            })
            .catch(() => setSeries([]));
          resetMatch();
        })
        .catch(() =>
          setNotice(
            "Replay unavailable on the current board. Showing practice.",
          ),
        )
        .finally(() => setLoading(false));
  }, []);
  const { Board, simulate, name, bots, stats, descriptions } = games[index];
  const [seed, setSeed] = useState(10);
  const [recording, watch] = useState<Recording<Frame>>();
  const [saved, setSaved] = useState<Library["scripts"]>([]);
  const [turn, setTurn] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    request<Library>(games[index], "overview")
      .then((r) => setSaved(r.scripts))
      .catch(() =>
        setNotice(
          "Saved bots are unavailable. You can still play the four example bots.",
        ),
      );
  }, [index]);
  const options = [...bots, ...saved.map((e) => e.name)];
  const [draft, setDraft] = useState<[number, number]>([0, 1]);
  const changed = draft.some((v, i) => v !== players[i]);
  function selectPair(next: [number, number]) {
    setDraft(next);
    if (next.every((i) => i < bots.length)) start(next, seed);
  }
  async function start(next: [number, number], nextSeed: number) {
    if (busy) return;
    setNotice("");
    const remote = next.some((i) => i >= bots.length);
    try {
      if (remote) {
        setTurn(0);
        setBusy(true);
        play(false);
      }
      const result = remote
        ? await request<Recording<Frame>>(
            games[index],
            "practice",
            {
              players: next.map(
                (i) =>
                  games[index].sources[i]?.id ??
                  "script-" + saved[i - bots.length].id,
              ),
              seed: nextSeed,
            },
            "",
            setTurn,
          )
        : undefined;
      watch(result);
      pick(next);
      setDraft(next);
      setSeed(nextSeed);
      resetMatch();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Practice failed. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const practice = useMemo(
    () =>
      simulate(players.some((i) => i >= bots.length) ? [0, 1] : players, seed),
    [simulate, players, seed, bots],
  );
  const frames = recording?.frames ?? practice;
  const lineup = players.map(
    (id, s) =>
      recording?.players[s] ?? { name: bots[id], ...games[index].sources[id] },
  );
  const seriesIndex = series.indexOf(
    Number(new URLSearchParams(location.search).get("match")),
  );
  const last = frames.length - 1;
  const state = frames[frame];
  const finished = frame === last;
  const winner = state.outcome === "player1" ? 0 : 1;
  const result =
    state.outcome === "draw" ? "Draw" : lineup[winner].name + " wins";
  function resetMatch() {
    seek(0);
    play(!matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  useEffect(() => {
    if (human || !playing || finished) return;
    const timer = setInterval(
      () => seek((n) => Math.min(n + 1, last)),
      140 / speed,
    );
    return () => clearInterval(timer);
  }, [human, playing, speed, frames, finished, last]);
  if (loading) return <main className="page">Opening replay…</main>;
  return (
    <>
      <main id="games">
        <div className="arenaIntro">
          <div>
            <div className="kicker">LLM coding benchmark</div>
            <h1>{name}</h1>
          </div>
          <div>
            <p>
              BotArena tests how well language models turn game rules into a
              winning strategy. Each model writes three JavaScript bots that
              compete on their own in a Snake tournament.
            </p>
            <div className="introLinks">
              <a href={link("/leaderboard")}>See the results →</a>
              <a href={link("/about")}>How the benchmark works</a>
            </div>
          </div>
        </div>
        {!recording?.run && (
          <div className="arenaMode">
            <button
              aria-pressed={!human}
              onClick={() => {
                history.replaceState(null, "", link("/"));
                setHuman(false);
              }}
            >
              Watch bots
            </button>
            <button
              disabled={busy}
              aria-pressed={human && !fileMode}
              onClick={() => {
                setFileMode(false);
                setHuman(true);
              }}
            >
              Play a bot
            </button>
            <button
              disabled={busy}
              aria-pressed={human && fileMode}
              onClick={() => {
                setFileMode(true);
                setHuman(true);
              }}
            >
              Test my bot
            </button>
          </div>
        )}
        {human ? (
          <Human
            key={String(fileMode)}
            fileMode={fileMode}
            initial={
              params.get("play") ??
              games[index].sources[draft[1]]?.id ??
              "script-" + saved[draft[1] - bots.length]?.id
            }
            seed={params.has("play") ? duelSeed : seed}
          />
        ) : (
          <>
            {spectator && !recording && (
              <p className="exampleNote">
                Try the four example bots below or{" "}
                <a href={link("/leaderboard") + "#matches"}>
                  watch a tournament replay
                </a>
                .
              </p>
            )}
            {notice && <p role="alert">{notice}</p>}
            <section>
              {players.map((id, s) => (
                <article className={s ? "mint" : "purple"} key={s}>
                  <strong>PLAYER {s + 1}</strong>

                  <h2 title={recording ? lineup[s].name : descriptions[id]}>
                    {lineup[s].name}
                  </h2>
                  {stats(state, s).map(({ label, value }) => (
                    <div className="stat" key={label}>
                      {label}
                      <b>{value}</b>
                    </div>
                  ))}
                </article>
              ))}
              <div className="screen">
                <Board state={state} />
                <div className="matchline">
                  <span>
                    {recording?.run ? "Ranked" : "Practice"} · Turn {frame} /{" "}
                    {last}
                  </span>
                  <span role="status">
                    {finished
                      ? result + " · " + games[index].describeEnd(state)
                      : playing
                        ? "Playing"
                        : "Paused"}
                  </span>
                </div>
                <div className="bar">
                  <button
                    disabled={last === 0}
                    aria-label={playing && !finished ? "Pause" : "Play"}
                    onClick={() => {
                      if (finished) seek(0);
                      play(finished || !playing);
                    }}
                  >
                    {playing && !finished ? (
                      <Pause fill="currentColor" />
                    ) : (
                      <Play fill="currentColor" />
                    )}
                  </button>
                  <button
                    aria-label="Next frame"
                    disabled={finished}
                    onClick={() => {
                      play(false);
                      seek(Math.min(frame + 1, last));
                    }}
                  >
                    <StepForward />
                  </button>
                  <button aria-label="Restart" onClick={() => seek(0)}>
                    <RotateCcw />
                  </button>
                  <input
                    aria-label="Replay position"
                    type="range"
                    min={0}
                    max={last}
                    value={frame}
                    onChange={(e) => {
                      play(false);
                      seek(+e.target.value);
                    }}
                  />
                  <button
                    aria-label="Change speed"
                    onClick={() => rate(speed === 4 ? 0.5 : speed * 2)}
                  >
                    {speed}×
                  </button>
                </div>
              </div>
            </section>
            {recording?.run ? (
              <div className="archive">
                <span>
                  {recording.run ? "Ranked replay" : "Unranked practice"} · Seed{" "}
                  {recording.seed}
                </span>
                {seriesIndex >= 0 && series.length > 1 && (
                  <>
                    <a
                      href={link(
                        "/?match=" +
                          series[
                            (seriesIndex + series.length - 1) % series.length
                          ],
                      )}
                    >
                      ← Previous
                    </a>
                    <span>
                      Game {seriesIndex + 1} of {series.length} in this pairing
                    </span>
                    <a
                      href={link(
                        "/?match=" + series[(seriesIndex + 1) % series.length],
                      )}
                    >
                      Next →
                    </a>
                  </>
                )}
                <a href={link("/leaderboard")}>Leaderboard</a>
                {recording.players.map(
                  (p) =>
                    canChallenge(p.id) && (
                      <a key={p.id} href={challenge(p.id, recording.seed)}>
                        Play {p.name}
                      </a>
                    ),
                )}
                {recording.failures.map(
                  (error, i) =>
                    error && (
                      <span key={i}>
                        {lineup[i].name} · {error}
                      </span>
                    ),
                )}
                <button
                  onClick={() => {
                    history.replaceState(null, "", link("/"));
                    watch(undefined);
                    resetMatch();
                  }}
                >
                  Back to practice
                </button>
              </div>
            ) : (
              <>
                {busy && (
                  <p className="runStatus" role="status">
                    {turn
                      ? "Turn " +
                        turn.toLocaleString() +
                        " of up to " +
                        turnLimit.toLocaleString()
                      : "Starting practice…"}
                    <progress
                      aria-label="Practice turns"
                      max={turnLimit}
                      value={turn || undefined}
                    />
                  </p>
                )}
                {recording?.failures.map(
                  (f, i) =>
                    f && (
                      <p key={i} role="alert">
                        {lineup[i].name} · {f}
                      </p>
                    ),
                )}
                <fieldset className="practiceControls" disabled={busy}>
                  <footer>
                    <Picker
                      label="Game"
                      options={games.map((g) => g.name)}
                      value={index}
                      set={(v) => {
                        choose(v);
                        seek(0);
                        pick([0, 1]);
                      }}
                    />
                    {draft.map((id, s) => (
                      <Picker
                        label={"Player " + (s + 1)}
                        key={s}
                        options={options}
                        value={id}
                        set={(v) => {
                          const next: [number, number] = [...draft];
                          if (next[1 - s] === v) next[1 - s] = id;
                          next[s] = v;
                          selectPair(next);
                        }}
                      />
                    ))}
                    <button
                      aria-label="Shuffle bots"
                      title="Shuffle bots"
                      onClick={() => {
                        const a =
                          (draft[0] +
                            1 +
                            Math.floor(Math.random() * (options.length - 1))) %
                          options.length;
                        selectPair([
                          a,
                          (a +
                            1 +
                            Math.floor(Math.random() * (options.length - 1))) %
                            options.length,
                        ]);
                      }}
                    >
                      <Shuffle />
                    </button>
                  </footer>
                  {changed && !busy && (
                    <p className="runStatus">
                      Ready to play {options[draft[0]]} vs {options[draft[1]]}.
                      Select Run to start.
                    </p>
                  )}
                  <form
                    className="seed"
                    onSubmit={(e) => {
                      e.preventDefault();
                      start(
                        draft,
                        Number(new FormData(e.currentTarget).get("seed")),
                      );
                    }}
                  >
                    <label>
                      Seed{" "}
                      <input
                        key={players.join("-") + "-" + seed}
                        name="seed"
                        type="number"
                        min="0"
                        max="4294967295"
                        required
                        defaultValue={seed}
                      />
                    </label>
                    <button type="submit">
                      {busy ? "Simulating…" : "Run"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        start(
                          draft,
                          (seed +
                            1 +
                            Math.floor(Math.random() * 4294967295)) >>>
                            0,
                        );
                      }}
                    >
                      <Dices size={17} />
                      New match
                    </button>
                  </form>
                </fieldset>
              </>
            )}
            <div className="sources">
              {lineup.map((bot, s) =>
                !bot.source ? (
                  <div key={s} className="privateCode">
                    {bot.name} · Private source
                  </div>
                ) : (
                  <Source
                    key={s}
                    name={"P" + (s + 1) + " · " + bot.name + " / Source"}
                    source={bot.source}
                    description={
                      bot.id.startsWith("script-")
                        ? "Submitted JavaScript"
                        : "Shared TypeScript module · Entry “" +
                          bot.id +
                          "” in the controller list."
                    }
                  />
                ),
              )}
            </div>
          </>
        )}
      </main>
    </>
  );
}
const page = spectator
  ? "/" + (new URLSearchParams(location.search).get("page") ?? "")
  : location.pathname.replace(/\/$/, "");
const game = games[0];
if (spectator && inboxURL) {
  const query = new URLSearchParams(location.search);
  const label =
    page === "/leaderboard"
      ? "leaderboard"
      : page === "/about"
        ? "about"
        : page === "/submit"
          ? "submit"
          : query.has("match")
            ? "replay"
            : query.get("test") === "1"
              ? "test"
              : query.has("play")
                ? "play"
                : "arena";
  if (
    navigator.doNotTrack !== "1" &&
    !(navigator as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl
  )
    void fetch(inboxURL + "/views/" + label, {
      method: "POST",
      referrerPolicy: "no-referrer",
      credentials: "omit",
      redirect: "error",
      keepalive: true,
    }).catch(() => {});
}
document.title =
  "BotArena · " +
  ((
    {
      "/leaderboard": "Leaderboard",
      "/about": "About",
      "/admin": "Owner",
      "/submit": "Submit a bot",
    } as Record<string, string>
  )[page] || "Snake Duel · LLM coding benchmark");
createRoot(document.getElementById("root")!).render(
  <>
    <Nav page={page} />
    {page === "/leaderboard" ? (
      <Leaderboard game={game} />
    ) : page === "/about" ? (
      <About />
    ) : !spectator && page === "/admin" ? (
      <Admin game={game} />
    ) : page === "/submit" ? (
      <Submission game={game} />
    ) : (
      <App />
    )}
  </>,
);
