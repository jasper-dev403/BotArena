import { useEffect, useState } from "react";
import { request, type Game } from "./Competition";

type Count = { label: string; n: number };
type Report = {
  today: string;
  counts: (Count & { day: string; kind: "page" | "device" })[];
  countries: Count[];
};
const pages: Record<string, string> = {
  arena: "Arena",
  leaderboard: "Leaderboard",
  about: "About",
  submit: "Submit a bot",
  replay: "Replay",
  play: "Play a bot",
  test: "Test my bot",
};
const stamp = (day: string) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const fmt = (n: number) => n.toLocaleString("en-US");

function Breakdown({
  name,
  rows,
  total,
}: {
  name: string;
  rows: Count[];
  total: number;
}) {
  return (
    <div>
      <h3>{name}</h3>
      {rows.length === 0 ? (
        <p className="caption">
          {name === "Top countries"
            ? "Countries appear after five views."
            : "No views recorded yet."}
        </p>
      ) : (
        rows.map((r) => (
          <div className="trafficRow" key={r.label}>
            <span>{r.label}</span>
            <span>{fmt(r.n)}</span>
            <div>
              <div style={{ width: (100 * r.n) / Math.max(total, 1) + "%" }} />
            </div>
          </div>
        ))
      )}
    </div>
  );
}
export function Traffic({ game, token }: { game: Game; token: string }) {
  const [data, set] = useState<Report>(),
    [error, fail] = useState(""),
    [refresh, again] = useState(0),
    [busy, wait] = useState(true);
  useEffect(() => {
    const ctrl = new AbortController();
    wait(true);
    fail("");
    request<Report>(
      game,
      "admin",
      { action: "traffic" },
      token,
      undefined,
      ctrl.signal,
    )
      .then((r) => {
        if (!ctrl.signal.aborted) set(r);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) fail(e.message);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) wait(false);
      });
    return () => ctrl.abort();
  }, [game, token, refresh]);
  return (
    <div className="traffic">
      <div className="strap">
        <h2>Site traffic</h2>
        <button
          className="challenge"
          disabled={busy}
          onClick={() => again((n) => n + 1)}
        >
          {busy ? "Loading…" : "Update counts"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {data && <ReportView data={data} />}
    </div>
  );
}
function ReportView({ data }: { data: Report }) {
  const days = Array.from({ length: 30 }, (_, i) =>
    new Date(Date.parse(data.today) - (29 - i) * 86400000)
      .toISOString()
      .slice(0, 10),
  );
  const byDay = days.map((d) =>
    data.counts
      .filter((r) => r.day === d && r.kind === "page")
      .reduce((a, r) => a + r.n, 0),
  );
  const total = byDay.reduce((a, b) => a + b, 0);
  const peak = Math.max(1, ...byDay);
  const regions = new Intl.DisplayNames(["en"], { type: "region" });
  function group(kind: "page" | "device") {
    const amounts = new Map<string, number>();
    for (const r of data.counts)
      if (r.kind === kind)
        amounts.set(r.label, (amounts.get(r.label) ?? 0) + r.n);
    return [...amounts]
      .map(([label, n]) => ({
        label: kind === "page" ? (pages[label] ?? label) : label,
        n,
      }))
      .sort((a, b) => b.n - a.n);
  }
  return (
    <>
      <p className="caption">
        Page views · {stamp(days[0])} – {stamp(data.today)} UTC · Includes
        repeat visits and reloads.
      </p>
      <div className="trafficStats">
        {[
          ["Today", byDay[29]],
          ["Last 7 days", byDay.slice(-7).reduce((a, b) => a + b, 0)],
          ["Last 30 days", total],
        ].map(([label, value]) => (
          <div key={label}>
            {label}
            <b>{fmt(Number(value))}</b>
          </div>
        ))}
      </div>
      <div className="trafficPlot" aria-label="Page views by day">
        {days.map((day, i) => (
          <div
            key={day}
            title={stamp(day) + " · " + fmt(byDay[i])}
            aria-label={stamp(day) + " · " + fmt(byDay[i]) + " views"}
            tabIndex={0}
          >
            <span style={{ height: (100 * byDay[i]) / peak + "%" }} />
          </div>
        ))}
      </div>
      <div className="trafficAxis">
        {[0, 7, 14, 21, 29].map((i) => (
          <span key={i}>{stamp(days[i])}</span>
        ))}
      </div>
      {!total && (
        <p>
          Counts start when the public site receives its first measured visit.
          Local browsing is excluded.
        </p>
      )}
      <div className="trafficLists">
        <Breakdown name="Pages" total={total} rows={group("page")} />
        <Breakdown name="Devices" total={total} rows={group("device")} />
        <Breakdown
          name="Top countries"
          total={total}
          rows={data.countries.map((r) => ({
            ...r,
            label: regions.of(r.label) ?? r.label,
          }))}
        />
      </div>
      <p className="caption">
        These are estimates from page loads. Switching tabs inside the arena
        doesn’t count as a new page. Blocking, privacy preferences and rate
        limits can reduce counts. Device and country are approximate. No
        individual visitor history is stored.
      </p>
    </>
  );
}
