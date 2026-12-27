import { Traffic } from "./Traffic";
import { Trial } from "./Trial";
import { Inbox } from "./Inbox";
import { Official } from "./Official";
import { automaticLimit, workerLimit } from "./workers";
import { useState, useEffect } from "react";
import { request, Source, type Game } from "./Competition";
import type { BoardData } from "./Pages";
export type Entry = {
  quarantined?: boolean;
  slot: number | null;
  label: string;
  id: number;
  name: string;
  kind: string;
  version: string;
  generation: string;
  shared: number;
  created: string;
  status: string;
  official: number;
  model: string;
};
type Job = {
  publishing?: boolean;
  approvingId?: number;
  draftIds?: number[];
  models?: string[];
  elapsedMs?: number;
  width?: number;
  adaptive?: boolean;
  held?: boolean;
  state: string;
  detail: string;
  done: number;
  total: number;
  action: string;
};
type AdminData = BoardData & {
  inbox: boolean;
  entries: Entry[];
  job: Job | null;
  profile: {
    measured: number;
    turns: number;
    limits: number;
    limitDraws: number;
    limitShare: number;
    rate: number;
    bots: {
      id: string;
      count: number;
      avg: number;
      p50: number;
      p95: number;
      max: number;
      heap: number;
      cpuMax: number | null;
      retries: number;
      stalls: number;
      cached: number;
      timeouts: number;
    }[];
  };
};
type Preview = { id: number; source: string; prompt?: string };
export function Admin({ game }: { game: Game }) {
  const [token, unlock] = useState("");
  const [data, set] = useState<AdminData>();
  const [preview, show] = useState<Preview>();
  const [tab, choose] = useState("Official");
  const [inboxRefresh, refreshInbox] = useState(0);
  const [workers, setWorkers] = useState<number | "adaptive">(0);
  const [busy, working] = useState(false);
  const [communityRun, track] = useState<{
    controller: AbortController;
    done: number;
    total: number;
  }>();
  const [status, say] = useState("");
  async function task(fn: () => Promise<void>) {
    working(true);
    say("");
    try {
      await fn();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Request failed";
      if (message === "Owner sign-in required") {
        unlock("");
        set(undefined);
        show(undefined);
      }
      say(message);
    } finally {
      working(false);
    }
  }
  async function refresh(key = token) {
    set(await request<AdminData>(game, "admin", undefined, key));
  }
  const job = data?.job;
  const locked = job && ["running", "paused", "failed"].includes(job.state);
  useEffect(() => {
    if (!token || busy || (job?.state !== "running" && !job?.publishing))
      return;
    let stopped = false;
    let timer: number;
    async function poll() {
      try {
        const next = await request<Job | null>(
          game,
          "admin/job",
          undefined,
          token,
        );
        if (stopped) return;
        if (next?.state !== "running" && !next?.publishing) {
          await task(() => refresh());
          return;
        }
        set((prev) => prev && { ...prev, job: next });
        say("");
        timer = window.setTimeout(poll, 850);
      } catch (err) {
        if (stopped) return;
        if (err instanceof Error && err.message === "Owner sign-in required") {
          unlock("");
          set(undefined);
          show(undefined);
          say(err.message);
          return;
        }
        say("Cannot reach server. Retrying…");
        timer = window.setTimeout(poll, 3000);
      }
    }
    timer = window.setTimeout(poll, 500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [game, token, busy, job?.state, job?.publishing]);
  function act(
    action: string,
    confirmText: string,
    id?: number,
    seeds?: number,
    name?: string,
    draftIds?: number[],
  ) {
    if (!window.confirm(confirmText)) return;
    task(async () => {
      const result = await request<{ played?: number; job?: Job }>(
        game,
        "admin",
        {
          action,
          id,
          seeds,
          name,
          draftIds,
          workers: workers || undefined,
          revision: data?.revision,
        },
        token,
      );
      show(undefined);
      await refresh();
      say(result.job ? "" : "Saved.");
    });
  }
  if (!data)
    return (
      <main className="page narrow">
        <div className="kicker">Owner access</div>
        <h1>Sign in</h1>
        <p>
          Run <code>npm run admin</code> in a second terminal in the project
          folder. The code works once for five minutes.
        </p>
        <form
          className="login"
          onSubmit={(e) => {
            e.preventDefault();
            const code = String(
              new FormData(e.currentTarget).get("code"),
            ).trim();
            task(async () => {
              const r = await request<{ token: string }>(game, "login", {
                code,
              });
              unlock(r.token);
              await refresh(r.token);
            });
          }}
        >
          <input
            aria-label="One-time code"
            placeholder="One-time code"
            name="code"
            type="password"
            required
            autoComplete="off"
          />
          <button disabled={busy} className="submit">
            Sign in
          </button>
        </form>
        <p role="status">{status}</p>
      </main>
    );
  const { entries, profile, standings, seeds } = data;
  const workerSelection = (
    <fieldset disabled={busy}>
      <h2>Match workers</h2>
      <p>
        Each worker plays one match at a time. Running more matches together
        uses more CPU and memory. Every bot keeps the same decision budget. The
        setting applies when you start or resume a run in this tab.
      </p>
      <label>
        Parallel games{" "}
        <select
          style={{ width: "auto" }}
          value={workers}
          onChange={(e) =>
            setWorkers(
              e.target.value === "adaptive"
                ? "adaptive"
                : Number(e.target.value),
            )
          }
        >
          <option value={0}>Automatic (up to {automaticLimit})</option>
          <option value="adaptive">Adaptive (up to {workerLimit})</option>
          {Array.from({ length: workerLimit }, (_, i) => i + 1).map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      {workers === "adaptive" && (
        <p>
          Adaptive tries several worker counts during play, then keeps the
          fastest measured setting. Waiting games keep their place. The rate
          shows decisions per second.
        </p>
      )}
    </fieldset>
  );
  const pending = entries.filter(
    (e) => !e.slot && e.status === "pending",
  ).length;
  const visible = entries.filter((e) =>
    tab === "Review"
      ? !e.slot && e.status === "pending"
      : tab === "Roster"
        ? e.status === "active"
        : ["removed", "rejected"].includes(e.status),
  );
  return (
    <main className="page owner">
      <div className="strap">
        <div className="kicker">{game.name} / Owner</div>
        <div className="actions">
          <button
            disabled={busy}
            onClick={() => {
              refreshInbox((n) => n + 1);
              task(() => refresh());
            }}
          >
            Refresh
          </button>
          <button
            disabled={busy}
            onClick={() =>
              task(async () => {
                await request(game, "admin", { action: "logout" }, token);
                unlock("");
                set(undefined);
                show(undefined);
              })
            }
          >
            Sign out
          </button>
        </div>
      </div>
      <h1>Competition desk</h1>
      <p>
        {pending + " in local review"} · {standings.length} ranked bots ·{" "}
        {data.matches.length} matches · {seeds} seeds
      </p>
      {data.version !== game.version && (
        <p className="ruleChange">
          Rebuild in Settings to apply the current rules.
        </p>
      )}
      <div className="tabs">
        {[
          "Review",
          "Official",
          "Roster",
          "Archive",
          "Performance",
          "Traffic",
          "Settings",
        ].map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              choose(t);
              show(undefined);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {communityRun ? (
        <div className="job">
          <p role="status">
            Community games verified · {communityRun.done} /{" "}
            {communityRun.total}
          </p>
          <progress value={communityRun.done} max={communityRun.total || 1} />{" "}
          <button onClick={() => communityRun.controller.abort()}>
            Cancel run
          </button>
        </div>
      ) : (
        <p role="status">{busy ? "Saving…" : status}</p>
      )}
      {job && (
        <section className="job">
          <div className="strap">
            <strong>
              {job.action === "rankModel"
                ? "Official model"
                : job.action === "approve"
                  ? "Admission"
                  : "Tournament"}{" "}
              · {job.state}
            </strong>
            <span>
              {job.done} / {job.total} matches
            </span>
          </div>
          {job.elapsedMs !== undefined && (
            <p>
              {Math.floor(job.elapsedMs / 60000)}m{" "}
              {Math.floor(job.elapsedMs / 1000) % 60}s elapsed including pauses
              · {job.adaptive ? "Up to " : ""}
              {job.width} workers
            </p>
          )}
          {!!job.models?.length && <p>{job.models.join(" · ")}</p>}
          <progress
            aria-label="Completed matches"
            value={job.done}
            max={job.total}
          />
          {job.state === "running" && (
            <p>
              Only finished matches count toward progress. Pause keeps them.
              Incomplete games restart on resume.
            </p>
          )}
          <p style={{ whiteSpace: "pre-line" }}>{job.detail}</p>
          {(job.state === "paused" || job.state === "failed") &&
            workerSelection}
          {job.state === "paused" &&
            job.action === "rankModel" &&
            job.draftIds && (
              <TournamentOptions
                key={job.total}
                paused={job}
                entries={entries}
                count={standings.length}
                version={game.version}
                seeds={seeds}
                rate={profile.rate}
                start={(action, text, n, ids) =>
                  act(action, text, undefined, n, undefined, ids)
                }
              />
            )}
          {locked && (
            <div className="actions">
              {job.state === "running" && job.adaptive && (
                <button
                  disabled={busy}
                  onClick={() =>
                    act(
                      job.held ? "continue" : "hold",
                      job.held
                        ? "Continue the games in memory?"
                        : "Hold at the next turn. Keep the server running to preserve unfinished games.",
                    )
                  }
                >
                  {job.held ? "Continue games" : "Hold in memory"}
                </button>
              )}
              {job.state === "running" ? (
                <button
                  disabled={busy}
                  onClick={() =>
                    act("pause", "Pause and keep completed games?")
                  }
                >
                  Pause
                </button>
              ) : (
                <button
                  disabled={busy}
                  onClick={() =>
                    act("resume", "Continue from the last completed match?")
                  }
                >
                  Resume
                </button>
              )}
              <button
                className="danger"
                disabled={busy}
                onClick={() =>
                  act(
                    "cancel",
                    "Discard this run and its saved progress? Published standings will stay unchanged.",
                  )
                }
              >
                Discard run
              </button>
            </div>
          )}
        </section>
      )}
      <div hidden={tab !== "Official"}>
        <Official
          game={game}
          token={token}
          entries={entries}
          count={standings.length}
          seeds={seeds}
          busy={busy}
          locked={!!locked}
          task={task}
          refresh={refresh}
          act={act}
          say={say}
        />
      </div>
      {tab === "Review" && (
        <>
          <Inbox
            game={game}
            token={token}
            online={data.inbox}
            busy={busy}
            task={task}
            refresh={refresh}
            reload={inboxRefresh}
          />
          <h2>Community league ({data.community?.length ?? 0})</h2>
          <p>
            Community bots play one another and the four built-ins in both seats
            on seeds 0–2. Each game runs twice. A mismatch, interruption or
            invalid move stops admission. Model scores stay unchanged.
          </p>
          {data.community?.map((row) => (
            <div className="strap" key={row.id}>
              <strong>
                {row.name} · {row.points} pts
              </strong>
              <button
                disabled={busy}
                onClick={() =>
                  act(
                    "removeCommunity",
                    "Archive " + row.name + " and remove its community games?",
                    row.id,
                  )
                }
              >
                Archive
              </button>
            </div>
          ))}
          <h2>Local review ({pending})</h2>
          {locked && (
            <p>
              You can review and reject submissions outside this tournament.
              Finish the run before changing the ranked roster.
            </p>
          )}
        </>
      )}
      <fieldset
        hidden={tab === "Official"}
        disabled={busy || (!!locked && tab !== "Review" && tab !== "Traffic")}
      >
        {tab === "Traffic" ? (
          data.inbox ? (
            <Traffic game={game} token={token} />
          ) : (
            <p>Connect the hosted inbox to view public site traffic.</p>
          )
        ) : tab === "Performance" ? (
          <>
            <h2>Decision times</h2>
            <p>
              {profile.measured} of {data.matches.length} matches timed ·{" "}
              {profile.rate.toFixed(2)} matches per worker-second ·{" "}
              {Math.round(profile.turns / (data.matches.length || 1))}{" "}
              turns/game
            </p>
            {profile.limits > 0 && (
              <p>
                {profile.limits} games reached the turn limit. Length decided{" "}
                {profile.limits - profile.limitDraws} of them and{" "}
                {profile.limitDraws} ended in a draw.{" "}
                {profile.measured > 0 &&
                  `These games accounted for ${(profile.limitShare * 100).toFixed(1)}% of recorded simulation time.`}
              </p>
            )}
            <p>
              Compare Max CPU with the 500 ms limit per attempt. Wall times
              include waiting and retries, so even a move over 500 ms on the
              clock can be legal. All times below are in milliseconds.
            </p>
            {profile.measured ? (
              <div className="sheet">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Bot",
                        "Moves",
                        "Reused",
                        "Mean wall",
                        "Median wall",
                        "P95 wall",
                        "Max wall",
                        "Max CPU",
                        "Stalls",
                        "Retries",
                        "Timeouts",
                        "Heap",
                      ].map((t) => (
                        <th key={t}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {profile.bots.map((b) => (
                      <tr key={b.id}>
                        <td>{standings.find((s) => s.id === b.id)?.name}</td>
                        <td>{b.count}</td>
                        <td>{b.cached || "—"}</td>
                        {[b.avg, b.p50, b.p95, b.max].map((n, i) => (
                          <td key={i}>{n.toFixed(3)}</td>
                        ))}
                        <td>{b.cpuMax == null ? "—" : b.cpuMax.toFixed(1)}</td>
                        <td>{b.stalls}</td>
                        <td>{b.retries}</td>
                        <td>{b.timeouts}</td>
                        <td>
                          {b.heap ? Math.round(b.heap / 1024) + " KiB" : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>
                Earlier matches have no timing data. The next approval collects
                it for the new pairings.
              </p>
            )}
            <p className="caption">
              Reused moves came from equivalent positions earlier in the same
              game. A second CPU timeout loses the match unless both bots fail.
              Heap is the largest end-of-match snapshot. Native baselines have
              no heap reading. Simulation rate excludes database writes. Machine
              load affects timings.
            </p>
          </>
        ) : tab === "Settings" ? (
          <>
            {!locked && workerSelection}
            {locked && (
              <p>
                Finish or discard the current run before rebuilding. Discarding
                removes its checkpoints.
              </p>
            )}
            {seeds < 100 && (
              <>
                <h2>Add starting boards</h2>
                <p>
                  Keep the {data.matches.length} completed matches. Each
                  additional seed plays{" "}
                  {standings.length * (standings.length - 1)} new matches across
                  the current roster.
                </p>
                <form
                  className="login"
                  key={seeds}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const n = Number(
                      new FormData(e.currentTarget).get("additional"),
                    );
                    act(
                      "extend",
                      `Play ${n * standings.length * (standings.length - 1)} new matches and expand to ${seeds + n} seeds?`,
                      undefined,
                      seeds + n,
                    );
                  }}
                >
                  <label>
                    Additional seeds
                    <input
                      name="additional"
                      type="number"
                      min={1}
                      max={100 - seeds}
                      required
                      defaultValue={1}
                    />
                  </label>
                  <button className="submit">Extend tournament</button>
                </form>
              </>
            )}
            <TournamentOptions
              key={data.revision}
              entries={entries}
              count={standings.length}
              version={game.version}
              seeds={seeds}
              rate={profile.rate}
              start={(action, text, n, ids) =>
                act(action, text, undefined, n, undefined, ids)
              }
            />
          </>
        ) : (
          <>
            <p>
              {tab === "Review"
                ? "Review the source before ranking. Imported files are eligible only for the community league. Confirm permission before ranking older test submissions."
                : tab === "Roster"
                  ? "Community bots compete individually. Removing a three-script model archives all three outputs."
                  : "Removed and rejected bots stay out of practice and rankings. Restore to return them to review."}
            </p>

            {!visible.length && (
              <p className="empty">
                {tab === "Review"
                  ? "No bots saved for local review."
                  : "No entries here."}
              </p>
            )}
            {visible.map((e) => (
              <div key={e.id} className="review">
                <div className="strap">
                  <h2>
                    {e.name} #{e.id}{" "}
                    {e.official ? (
                      <span className="official">Official · {e.model}</span>
                    ) : null}
                  </h2>
                  <button
                    onClick={() => {
                      if (preview?.id === e.id) show(undefined);
                      else
                        task(async () =>
                          show({
                            ...(await request<Preview>(
                              game,
                              "scripts/" + e.id,
                              undefined,
                              token,
                            )),
                            id: e.id,
                          }),
                        );
                    }}
                  >
                    {preview?.id === e.id ? "Hide" : "Review source"}
                  </button>
                </div>
                <p className="micro">
                  {e.status} ·{" "}
                  {e.slot ? "Official output " + e.slot + " · " : ""}
                  {e.kind || "legacy"} ·{" "}
                  {e.shared ? "Shared code" : "Private code"} · {e.created} UTC
                </p>
                <p>{e.generation}</p>
                <fieldset disabled={!!locked}>
                  <form
                    className="login"
                    key={e.name}
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      const name = String(
                        new FormData(ev.currentTarget).get("name"),
                      ).trim();
                      if (name && name !== e.name)
                        act(
                          "rename",
                          "Rename " + e.name + " to " + name + "?",
                          e.id,

                          undefined,
                          name,
                        );
                    }}
                  >
                    <input
                      required
                      maxLength={40}
                      aria-label={"Name for " + e.name}
                      name="name"
                      defaultValue={e.name}
                    />
                    <button>Rename</button>
                  </form>
                </fieldset>
                {preview?.id === e.id && (
                  <>
                    <pre>{preview.source}</pre>
                    {preview.prompt && (
                      <Source name="Submitted prompt" source={preview.prompt} />
                    )}
                  </>
                )}
                <div className="actions">
                  {e.shared ? (
                    <button
                      disabled={!!locked}
                      onClick={() =>
                        act("hide", "Make this code private permanently?", e.id)
                      }
                    >
                      Make private
                    </button>
                  ) : null}
                  {tab === "Review" ? (
                    <>
                      {e.quarantined ? (
                        job?.state === "running" ? (
                          <p>Sample checks resume after ranked play stops.</p>
                        ) : (
                          <>
                            <ScreenBot game={game} token={token} id={e.id} />
                            <button
                              className="submit"
                              disabled={busy || preview?.id !== e.id}
                              onClick={() => {
                                if (
                                  !window.confirm(
                                    "Rank " +
                                      e.name +
                                      " in the community league? Confirm the author agreed to publish the name and scores. The script stays private.",
                                  )
                                )
                                  return;
                                task(async () => {
                                  const controller = new AbortController();
                                  track({
                                    controller,
                                    done: 0,
                                    total:
                                      6 * (4 + (data.community?.length ?? 0)),
                                  });
                                  try {
                                    await request(
                                      game,
                                      "admin",
                                      { action: "rankCommunity", id: e.id },
                                      token,
                                      (done, total) =>
                                        track({
                                          controller,
                                          done,
                                          total: total ?? 0,
                                        }),
                                      controller.signal,
                                    );
                                    show(undefined);
                                    await refresh();
                                    say("Added to the community league.");
                                  } catch (error) {
                                    if (!controller.signal.aborted) throw error;
                                    await refresh();
                                    say(
                                      "Stopped. Review the community table for the latest saved results.",
                                    );
                                  } finally {
                                    track(undefined);
                                  }
                                });
                              }}
                            >
                              {preview?.id === e.id
                                ? "Rank in community league"
                                : "Review source to rank"}
                            </button>
                          </>
                        )
                      ) : (
                        <button
                          disabled={!!locked || preview?.id !== e.id}
                          className="submit"
                          onClick={() =>
                            act(
                              "approve",
                              "Publish " +
                                e.name +
                                " and run " +
                                2 * standings.length * seeds +
                                " matches?",
                              e.id,
                            )
                          }
                        >
                          Approve & rank
                        </button>
                      )}
                      <button
                        disabled={!!locked && job?.approvingId === e.id}
                        onClick={() =>
                          act(
                            "rejectPending",
                            "Move " + e.name + " to the archive?",
                            e.id,
                          )
                        }
                      >
                        {locked && job?.approvingId === e.id
                          ? "In tournament"
                          : "Reject"}
                      </button>
                    </>
                  ) : tab === "Roster" ? (
                    <>
                      {e.official && !e.slot ? (
                        <button
                          onClick={() =>
                            act(
                              "clearBadge",
                              "Move this older single-script entry to the community rankings? This can’t be reversed.",
                              e.id,
                            )
                          }
                        >
                          Clear legacy badge
                        </button>
                      ) : null}
                      <button
                        className="danger"
                        onClick={() =>
                          act(
                            "remove",
                            e.slot
                              ? "Archive all three outputs from " +
                                  e.model +
                                  "?"
                              : "Remove " +
                                  e.name +
                                  " from public play and exclude its results? The archive will remain.",
                            e.id,
                          )
                        }
                      >
                        {e.slot ? "Archive model" : "Remove bot"}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() =>
                          act(
                            "restore",
                            e.slot
                              ? "Return to official drafts?"
                              : "Return to review?",
                            e.id,
                          )
                        }
                      >
                        {e.slot ? "Restore to drafts" : "Restore to review"}
                      </button>
                      <button
                        className="danger"
                        onClick={() =>
                          act(
                            "delete",
                            "Permanently delete " +
                              e.name +
                              " #" +
                              e.id +
                              " and its source, prompt and notes? Historical results remain anonymous. Backups are unchanged. This cannot be undone.",
                            e.id,
                          )
                        }
                      >
                        Delete permanently
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </>
        )}
      </fieldset>
    </main>
  );
}
function Planner({
  count,
  seeds,
  rate,
}: {
  count: number;
  seeds: number;
  rate: number;
}) {
  const [models, setModels] = useState(Math.max(1, count - 4));
  const [sample, setSample] = useState(seeds);
  return (
    <details className="planner">
      <summary>Estimate serial tournament time</summary>
      <p>
        Compare generation counts with four baselines. Estimates use the
        measured speed of this board. More complex bots or longer games can take
        much longer.
      </p>
      <div className="login">
        <label>
          Models
          <input
            type="number"
            min={1}
            max={200}
            value={models || ""}
            onChange={(e) =>
              setModels(
                Math.min(200, Math.max(0, Math.floor(Number(e.target.value)))),
              )
            }
          />
        </label>
        <label>
          Seeds
          <input
            type="number"
            min={1}
            max={100}
            value={sample || ""}
            onChange={(e) =>
              setSample(
                Math.min(100, Math.max(0, Math.floor(Number(e.target.value)))),
              )
            }
          />
        </label>
      </div>
      {!!models &&
        !!sample &&
        [1, 3].map((k) => {
          const n = 4 + k * models;
          const total = sample * n * (n - 1);
          return (
            <p key={k}>
              <b>{k === 1 ? "One script" : "Three scripts"} per model</b> ·{" "}
              {total.toLocaleString()} games{" "}
              {rate > 0
                ? " · ~" +
                  Math.ceil(total / rate / 60).toLocaleString() +
                  " min"
                : ""}
            </p>
          );
        })}
    </details>
  );
}

function TournamentOptions({
  entries,
  count,
  version,
  seeds,
  rate,
  start,
  paused,
}: {
  paused?: Job;
  entries: Entry[];
  count: number;
  version: string;
  seeds: number;
  rate: number;
  start: (action: string, text: string, n?: number, ids?: number[]) => void;
}) {
  const [checked, check] = useState<number[]>([]);
  const [boards, setBoards] = useState(String(seeds));
  const pending = entries.filter((e) => e.slot && e.status === "pending");
  const drafts = [...new Set(pending.map((e) => e.label))]
    .map((label) => {
      const group = pending.filter((e) => e.label === label);
      const replace = entries.filter(
        (e) =>
          e.status === "active" &&
          e.official &&
          e.model.toLowerCase() === label.toLowerCase(),
      ).length;
      return { label, replace, group, id: group[0].id };
    })
    .filter(
      (d) =>
        d.group.length === 3 &&
        d.group.every((e) => e.version === version) &&
        (!paused ||
          (!d.replace &&
            !d.group.some((e) => paused.draftIds?.includes(e.id)))),
    );
  const selected = drafts.filter((d) => checked.includes(d.id));
  const ids = selected.flatMap((d) => d.group.map((e) => e.id));
  const activeDrafts = entries.filter((e) => paused?.draftIds?.includes(e.id));
  const activeReplaced = entries.filter(
    (e) =>
      e.official &&
      e.status === "active" &&
      activeDrafts.some((d) => d.label.toLowerCase() === e.model.toLowerCase()),
  ).length;
  const kept =
    count +
    activeDrafts.length -
    activeReplaced -
    selected.reduce((n, d) => n + d.replace, 0);
  const size = kept + ids.length;
  const extra = ids.length * (2 * kept + ids.length - 1) * seeds;
  const full = size * (size - 1) * Number(boards);
  const notes = selected
    .map((d) => d.label + (d.replace ? " (replaces current scripts)" : ""))
    .join("\n");
  if (paused && !drafts.length) return null;
  return (
    <>
      <h2>{paused ? "Add models before resuming" : "Tournament roster"}</h2>
      {drafts.length ? (
        <section className="batch">
          <div className="strap">
            <strong>Ready to rank</strong>
            <button
              type="button"
              onClick={() =>
                check(
                  selected.length === drafts.length
                    ? []
                    : drafts.map((d) => d.id),
                )
              }
            >
              {selected.length === drafts.length
                ? "Clear selection"
                : "Select all"}
            </button>
          </div>
          {drafts.map((d) => (
            <label key={d.id}>
              <input
                type="checkbox"
                checked={checked.includes(d.id)}
                onChange={(e) =>
                  check(
                    e.target.checked
                      ? [...checked, d.id]
                      : checked.filter((id) => id !== d.id),
                  )
                }
              />
              <span>
                {d.label}
                {d.replace > 0 && <strong> · Replaces current scripts</strong>}
              </span>
              <small>3/3</small>
            </label>
          ))}
          <p>
            {paused
              ? "Keep all " +
                paused.done +
                " finished games. Use Resume below to continue without adding models."
              : "Rank only trusted scripts you’ve reviewed. If hosted practice is enabled, official scripts also run on Cloudflare."}
          </p>
          {ids.length > 0 && (
            <button
              className="submit"
              type="button"
              onClick={() =>
                start(
                  paused ? "resume" : "rankModel",
                  "Keep existing pairings and play " +
                    extra.toLocaleString() +
                    " new matches?\n\n" +
                    notes,
                  undefined,
                  ids,
                )
              }
            >
              {paused ? "Add and resume" : "Rank selected"} ·{" "}
              {extra.toLocaleString()} new matches
            </button>
          )}
        </section>
      ) : (
        <p>No complete official drafts are waiting.</p>
      )}
      {!paused && (
        <>
          <h2>Full tournament</h2>
          <p>
            Replay every pairing for all {size} bots
            {selected.length > 0 ? " including the selected drafts" : ""}.
            Previous standings stay available until the run finishes.
          </p>
          <form
            className="login"
            onSubmit={(e) => {
              e.preventDefault();
              start(
                "rebuild",
                "Rebuild all " +
                  full.toLocaleString() +
                  " matches for " +
                  size +
                  " bots?" +
                  (notes ? "\n\nInclude\n" + notes : ""),
                Number(boards),
                ids.length ? ids : undefined,
              );
            }}
          >
            <label>
              Seed count
              <input
                type="number"
                min={1}
                max={100}
                value={boards}
                required
                onChange={(e) => setBoards(e.target.value)}
              />
            </label>
            <button className="submit">
              Rebuild standings · {full.toLocaleString()} matches
            </button>
          </form>
          <Planner count={size} seeds={seeds} rate={rate} />
        </>
      )}
    </>
  );
}

function ScreenBot({
  game,
  token,
  id,
}: {
  game: Game;
  token: string;
  id: number;
}) {
  const [busy, set] = useState(false),
    [note, say] = useState("");
  return (
    <div className="screenBot">
      <p>
        These checks run in WebAssembly. They cannot approve the bot or change
        scores.
      </p>
      <button
        disabled={busy}
        onClick={async () => {
          set(true);
          say("");
          try {
            const { passed, total, issue } = await request<{
              passed: number;
              total: number;
              issue: string | null;
            }>(game, "admin", { action: "screenCommunity", id }, token);
            say(
              passed +
                " / " +
                total +
                " positions repeated successfully. " +
                (issue
                  ? "Stopped at position " + (passed + 1) + " (" + issue + ")."
                  : "No issues in this sample."),
            );
          } catch (e) {
            say(e instanceof Error ? e.message : "Check failed.");
          } finally {
            set(false);
          }
        }}
      >
        {busy ? "Checking moves…" : "Check sample moves"}
      </button>
      <p role="status">{note}</p>
      <Trial game={game} id={id} token={token} busy={busy} set={set} />{" "}
    </div>
  );
}
