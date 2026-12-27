import { useState, useEffect, useMemo } from "react";
import { request, type Game } from "./Competition";
import { games } from "./games";
import { runMatch } from "./games/snake/match";
import { controllers } from "./games/snake/controllers";
type TestRun = { moves: string; issue: string | null };
type Result = { seed: number; opponent: string; runs: TestRun[] };
export function Trial({
  game,
  token,
  id,
  busy,
  set,
}: {
  game: Game;
  token: string;
  id: number;
  busy: boolean;
  set: (v: boolean) => void;
}) {
  const [result, save] = useState<Result>();
  const [error, say] = useState("");
  const [testing, wait] = useState(false);
  return (
    <details className="trial">
      <summary>Test against a built-in bot</summary>
      <p>
        Two games on the same board, switching sides. The check stops after 90
        seconds. An interrupted check has no score.
      </p>
      <form
        className="duelSetup"
        onSubmit={async (e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          set(true);
          wait(true);
          save(undefined);
          say("");
          try {
            save(
              await request<Result>(
                game,
                "admin",
                {
                  action: "screenCommunity",
                  id,
                  trial: {
                    opponent: values.get("opponent"),
                    seed: Number(values.get("seed")),
                  },
                },
                token,
              ),
            );
          } catch (err) {
            say(err instanceof Error ? err.message : "Could not run test.");
          } finally {
            set(false);
            wait(false);
          }
        }}
      >
        <label>
          Opponent
          <select name="opponent" disabled={busy}>
            {controllers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Seed
          <input
            name="seed"
            type="number"
            required
            defaultValue={0}
            min={0}
            max={4294967295}
            disabled={busy}
          />
        </label>
        <button className="submit" disabled={busy}>
          {testing ? "Testing both sides…" : "Run test"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && <Replay result={result} />}
    </details>
  );
}
function Replay({ result }: { result: Result }) {
  const [side, choose] = useState(0),
    [turn, seek] = useState(0),
    [playing, play] = useState(false);
  const { Board } = games[0];
  const pair = useMemo(
    () =>
      result.runs.map(({ moves }, i) => {
        const opponent = controllers.find(
          (c) => c.name === result.opponent,
        )!.choose;
        function pick({ tick }: { tick: number }) {
          if (tick >= moves.length) throw Error("Check ended");
          return (["up", "right", "down", "left"] as const)[
            Number(moves[tick])
          ];
        }
        return runMatch(i ? [opponent, pick] : [pick, opponent], result.seed)
          .frames;
      }),
    [result],
  );
  const frames = pair[side],
    last = frames.length - 1;
  useEffect(() => {
    if (!playing || turn >= last) return;
    const timer = setTimeout(() => seek((n) => n + 1), 120);
    return () => clearTimeout(timer);
  }, [turn, playing, last]);
  return (
    <>
      <p>
        Seed {result.seed} · {result.opponent} · Imported bot is{" "}
        {side ? "green" : "purple"}
      </p>
      <div className="actions">
        {pair.map((list, i) => {
          const end = list[list.length - 1],
            issue = result.runs[i].issue;
          const status = issue
            ? "Stopped (" + issue + ")"
            : end.outcome === "draw"
              ? "Draw"
              : end.outcome === (i === 0 ? "player1" : "player2")
                ? "Win"
                : "Loss";
          return (
            <button
              key={i}
              aria-pressed={side === i}
              onClick={() => {
                choose(i);
                seek(0);
                play(false);
              }}
            >
              P{i + 1} · {status} · {end.tick} turns
            </button>
          );
        })}
      </div>
      <div className="screen">
        <Board state={frames[turn]} />
        <div className="bar">
          <button
            disabled={!last}
            onClick={() => {
              if (turn === last) seek(0);
              play(turn === last || !playing);
            }}
          >
            {playing && turn < last ? "Pause" : "Play"}
          </button>
          <input
            aria-label="Review turn"
            type="range"
            min={0}
            max={last}
            value={turn}
            onChange={(e) => {
              play(false);
              seek(Number(e.target.value));
            }}
          />
          {turn}/{last}
        </div>
      </div>
    </>
  );
}
