import { filePlayer, readPracticeFile } from "./privateBot";
import { useState, useRef, useEffect } from "react";
import type { BoardData } from "./Pages";
import { games } from "./games";
import {
  request,
  challenge,
  canChallenge,
  link,
  spectator,
} from "./Competition";
import { humanMatch, turnLimit } from "./games/snake/match";
import { controllers } from "./games/snake/controllers";
import type { Direction, State } from "./games/snake/engine";

const keys: Record<string, Direction> = {
  arrowup: "up",
  arrowdown: "down",
  arrowleft: "left",
  arrowright: "right",
  w: "up",
  s: "down",
  a: "left",
  d: "right",
};
const arrows = { up: "↑", left: "←", down: "↓", right: "→" };

export function Human({
  fileMode,
  initial,
  seed: original,
}: {
  fileMode: boolean;
  initial: string;
  seed: number;
}) {
  const [opponent, pick] = useState(initial);
  const [seed, change] = useState(original);
  const [round, reset] = useState(0);
  const [pace, setPace] = useState(fileMode ? 1 : 0);
  const [localSource, setSource] = useState("");
  const [fast, trust] = useState(false);
  const [fileError, fileFail] = useState("");
  const [loading, load] = useState(false);
  const [board, update] = useState<BoardData>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let alive = true;
    request<BoardData>(games[0], "board")
      .then((data) => {
        if (alive) update(data);
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  const ranked = (board?.standings ?? []).filter(
    (b) => b.id.startsWith("script-") && canChallenge(b.id),
  );
  const current = ranked.find((r) => r.id === opponent);
  const local = controllers.findIndex((c) => c.id === opponent);
  const ready = local !== -1 || !!current;
  useEffect(() => {
    if (ready)
      history.replaceState(
        null,
        "",
        challenge(opponent, seed) + (fileMode ? "&test=1" : ""),
      );
  }, [ready, opponent, seed, fileMode]);
  return (
    <>
      {fileMode && (
        <div className="fileBox">
          <label>
            Local bot file{" "}
            <input
              type="file"
              accept=".js,.txt,.json"
              disabled={loading}
              onChange={async (e) => {
                const file = e.currentTarget.files?.[0];
                if (!file) return;
                trust(false);
                setSource("");
                fileFail("");
                load(true);
                reset((r) => r + 1);
                try {
                  setSource(await readPracticeFile(file));
                } catch (err) {
                  fileFail(
                    err instanceof Error ? err.message : "Unable to read file.",
                  );
                } finally {
                  load(false);
                }
              }}
            />
          </label>
          <p>
            Choose JavaScript with a decide(view) function or a BotArena
            download. The file stays in this tab.{" "}
            {local !== -1
              ? "The example bots run on your device."
              : "Against a ranked opponent, your moves and game settings go to the practice server."}{" "}
            Practice never affects rankings.
          </p>
          {localSource && (
            <label className="fileTrust">
              <input
                type="checkbox"
                checked={fast}
                onChange={(e) => trust(e.target.checked)}
              />{" "}
              Fast mode · I trust this file
            </label>
          )}
          {localSource && (
            <p>
              {fast
                ? "Runs in a separate browser worker without QuickJS’s memory cap. Only use code you trust."
                : "QuickJS isolates the script and limits memory. Complex searches can be slower."}
            </p>
          )}
          {fileError && <p role="alert">{fileError}</p>}
        </div>
      )}
      <div className="duelSetup">
        <label>
          Opponent{" "}
          <select
            aria-label="Opponent"
            value={opponent}
            onChange={(e) => {
              pick(e.target.value);
              e.target.blur();
            }}
          >
            {!ready && (
              <option disabled value={opponent}>
                {board || failed
                  ? "Choose another opponent"
                  : "Loading opponent…"}
              </option>
            )}
            {ranked.length > 0 && (
              <optgroup label="Ranked bots · Elo">
                {ranked.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.elo})
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Example bots">
              {controllers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label>
          Pace{" "}
          <select
            value={pace}
            onChange={(e) => {
              setPace(Number(e.target.value));
              e.target.blur();
            }}
          >
            <option value={0}>One move at a time</option>
            <option value={500}>Slow</option>
            <option value={260}>Normal</option>
            <option value={150}>Fast</option>
            {fileMode && <option value={1}>Full speed</option>}
          </select>
        </label>
      </div>
      {failed && (
        <p role="alert">
          Couldn’t load the rankings. You can still play the example bots.
        </p>
      )}
      {board && !ready && (
        <p role="alert">
          This opponent is unavailable. Choose a different bot.
        </p>
      )}
      {current && (
        <p className="duelRank">
          #{board!.standings.indexOf(current) + 1} · {current.elo} Elo ·{" "}
          <a href={link("/leaderboard?bot=" + current.id)}>Match history</a>
        </p>
      )}
      {ready && (!fileMode || !!localSource) && (
        <Round
          fast={fast}
          localSource={localSource}
          key={[opponent, seed, round, fast].join("/")}
          opponent={local}
          seed={seed}
          pace={pace}
          script={current ? Number(current.id.slice(7)) : undefined}
          name={current?.name ?? controllers[local].name}
          restart={() => reset((r) => r + 1)}
          next={() => change((s) => (s + 1) >>> 0)}
        />
      )}
      {spectator && current && (
        <p className="duelRank">
          Online practice uses the official script. Moves travel to the server
          and the game expires after one hour. Timing can differ from ranked
          play.
        </p>
      )}
    </>
  );
}
function Round({
  fast,
  localSource,
  opponent,
  script,
  name,
  seed,
  pace,
  restart,
  next,
}: {
  fast: boolean;
  localSource: string;
  opponent: number;
  script?: number;
  name: string;
  seed: number;
  pace: number;
  restart: () => void;
  next: () => void;
}) {
  const { Board, stats, describeEnd } = games[0];
  const [match] = useState(() =>
    humanMatch(seed, (controllers[opponent] ?? controllers[0]).choose),
  );
  const [session] = useState(() =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join(""),
  );
  const [state, show] = useState(match.initial),
    [moving, run] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [retry, setRetry] = useState<Direction>();
  const lock = useRef(false),
    queued = useRef<Direction | null>(null);

  const runner = useRef<ReturnType<typeof filePlayer> | null>(null);
  useEffect(
    () => () => {
      runner.current?.close();
      runner.current = null;
    },
    [],
  );
  const lastStart = useRef(0);
  const [timing, times] = useState("");
  const [thinking, think] = useState(false);
  async function botStep() {
    if (lock.current || done || error) return;
    lock.current = true;
    wait(true);
    try {
      lastStart.current = performance.now();
      think(true);
      const player = (runner.current ??= filePlayer(localSource, fast));
      const dir = await player.choose(state);
      if (runner.current !== player) return;
      lock.current = false;
      const choice = performance.now();
      think(false);
      await advance(dir);
      times(
        "Your bot " +
          Math.round(choice - lastStart.current) +
          " ms · Opponent " +
          Math.round(performance.now() - choice) +
          " ms",
      );
    } catch (err) {
      lock.current = false;
      wait(false);
      pause();
      think(false);
      runner.current?.close();
      runner.current = null;
      fail(err instanceof Error ? err.message : "Unable to run this file.");
    }
  }
  const done = state.outcome !== "playing";
  function pause() {
    run(false);
    queued.current = null;
  }
  useEffect(() => {
    pause();
  }, [pace]);
  async function advance(direction: Direction) {
    if (done || lock.current) return;
    fail("");
    setRetry(undefined);
    lock.current = true;
    try {
      if (script !== undefined) {
        wait(true);
        show(
          await request<State>(games[0], "human", {
            id: script,
            seed,
            session,
            direction,
            tick: state.tick,
          }),
        );
      } else show(match.move(direction));
    } catch (e) {
      pause();
      if (spectator && script !== undefined) setRetry(direction);
      fail(e instanceof Error ? e.message : "Restart this game.");
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  function input(direction: Direction) {
    if (done || error) return;
    if (pace && moving) {
      queued.current = direction;
      return;
    }
    if (lock.current) return;
    run(!!pace);
    void advance(direction);
  }
  useEffect(() => {
    if (!pace || !moving || done || busy || error) return;
    const timer = setTimeout(
      () => {
        if (localSource) {
          void botStep();
          return;
        }
        const [[x, y], [u, v]] = state.snakes[0];
        const straight =
          x === u ? (y < v ? "up" : "down") : x < u ? "left" : "right";
        void advance(queued.current ?? straight);
        queued.current = null;
      },
      localSource
        ? Math.max(
            0,
            (pace === 1
              ? script !== undefined && spectator
                ? 115
                : 16
              : pace) -
              (performance.now() - lastStart.current),
          )
        : pace,
    );
    return () => clearTimeout(timer);
  }, [state, moving, pace, busy, done, error]);
  useEffect(() => {
    if (localSource) return;
    function key(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.target instanceof HTMLSelectElement
      )
        return;
      const dir = keys[e.key.toLowerCase()];
      if (dir) {
        e.preventDefault();
        if (!e.repeat) input(dir);
      }
      if (e.key === "Escape") pause();
    }
    window.addEventListener("keydown", key);
    window.addEventListener("blur", pause);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", pause);
    };
  });
  return (
    <>
      <section>
        {[localSource ? "Your bot" : "You", name].map((label, s) => (
          <article key={s} className={s ? "mint" : "purple"}>
            <strong>PLAYER {s + 1}</strong>
            <h2>{label}</h2>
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
              Turn {state.tick} / {turnLimit}
            </span>
            <span role="status">
              {done
                ? (state.outcome === "draw"
                    ? "Draw"
                    : state.outcome === "player1"
                      ? localSource
                        ? "Your bot wins"
                        : "You win"
                      : localSource
                        ? "Your bot loses"
                        : "You lose") +
                  " · " +
                  describeEnd(state)
                : busy
                  ? thinking
                    ? "Your bot is thinking…"
                    : "Waiting for opponent…"
                  : error
                    ? "Stopped"
                    : moving
                      ? "Playing"
                      : !pace
                        ? localSource
                          ? "Ready"
                          : "Your move"
                        : state.tick
                          ? "Paused"
                          : "Ready"}
            </span>
          </div>
          <div className="bar humanBar">
            <span>Seed {seed}</span>
            {localSource && !pace && !done && (
              <button disabled={busy || !!error} onClick={botStep}>
                Step
              </button>
            )}
            {!!pace && !done && (
              <button
                onClick={() => (moving ? pause() : run(true))}
                disabled={!!error}
              >
                {moving ? "Pause" : state.tick ? "Resume" : "Start"}
              </button>
            )}
            <button onClick={restart}>Restart</button>
            <button onClick={next}>New board</button>
          </div>
        </div>
      </section>
      {localSource && timing && <p className="duelRank">{timing}</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          {retry && (
            <button className="challenge" onClick={() => advance(retry)}>
              Retry move
            </button>
          )}
        </p>
      )}
      {!localSource && (
        <div className="steer">
          <p>
            You’re purple. Use the arrow keys, WASD or the buttons.{" "}
            {pace ? "Press Esc to pause." : "Both snakes move when you do."}{" "}
            This game is unranked.
          </p>
          <div className="pad">
            {(Object.keys(arrows) as Direction[]).map((d) => (
              <button
                key={d}
                type="button"
                aria-label={"Move " + d}
                disabled={done || !!error || (!pace && busy)}
                onClick={() => input(d)}
              >
                {arrows[d]}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
