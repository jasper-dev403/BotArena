// Count independent totals only. No table of visitors, events, or linked attributes.
const pages = new Set([
  "arena",
  "leaderboard",
  "about",
  "submit",
  "replay",
  "play",
  "test",
]);
const utc = (ms) => new Date(ms).toISOString().slice(0, 10);
const start = (now) => utc(now - 29 * 86400000);
export function expireTraffic(db, now = Date.now()) {
  return db
    .prepare("DELETE FROM traffic_counts WHERE day < ?")
    .bind(start(now))
    .run();
}
export async function countPage(req, env, page, now = Date.now()) {
  const empty = (status) =>
    new Response(null, {
      status,
      headers: {
        "Access-Control-Allow-Origin": env.INBOX_ORIGIN,
        "Cache-Control": "no-store",
      },
    });
  if (!env.INBOX_ORIGIN || req.headers.get("Origin") !== env.INBOX_ORIGIN)
    return empty(403);
  if (
    req.method !== "POST" ||
    !pages.has(page) ||
    Number(req.headers.get("Content-Length") ?? 0) !== 0
  )
    return empty(400);
  if (req.headers.get("Sec-GPC") === "1" || req.headers.get("DNT") === "1")
    return empty(204);
  if (
    !(
      await env.LIMIT.limit({
        key: "page/" + (req.headers.get("CF-Connecting-IP") || "unknown"),
      })
    ).success
  )
    return empty(429);
  const agent = req.headers.get("User-Agent") ?? "";
  if (/bot\b|spider|crawler|headless|preview/i.test(agent)) return empty(204);
  const device = /ipad|tablet|android(?!.*mobile)/i.test(agent)
    ? "Tablet"
    : /mobile|iphone/i.test(agent)
      ? "Phone"
      : agent
        ? "Desktop"
        : "Unknown";
  const country = req.cf?.country;
  const day = utc(now);
  // Bound analytics writes on the shared free database. Never affect a page load.
  const total = await env.DB.prepare(
    "SELECT SUM(n) AS n FROM traffic_counts WHERE day=? AND kind='page'",
  )
    .bind(day)
    .first();
  if (total?.n >= 12000) return empty(204);
  const increment = (kind, label) =>
    env.DB.prepare(
      "INSERT INTO traffic_counts(day,kind,label,n) VALUES(?,?,?,1) ON CONFLICT(day,kind,label) DO UPDATE SET n=n+1",
    ).bind(day, kind, label);
  const counts = [increment("page", page), increment("device", device)];
  if (/^[A-Z]{2}$/.test(country ?? "") && country !== "XX")
    counts.push(increment("country", country));
  await env.DB.batch(counts);
  return empty(204);
}
export async function trafficReport(db, now = Date.now()) {
  const days = await db
    .prepare(
      "SELECT day,kind,label,n FROM traffic_counts WHERE day>=? AND day<=? AND kind IN ('page','device') ORDER BY day",
    )
    .bind(start(now), utc(now))
    .all();
  const countries = await db
    .prepare(
      "SELECT label,SUM(n) AS n FROM traffic_counts WHERE day>=? AND day<=? AND kind='country' GROUP BY label HAVING SUM(n)>=5 ORDER BY n DESC,label LIMIT 8",
    )
    .bind(start(now), utc(now))
    .all();
  return {
    today: utc(now),
    counts: days.results,
    countries: countries.results,
  };
}
