import { countPage, expireTraffic, trafficReport } from "./traffic.mjs";
import { communityDraft } from "../src/community.ts";
import { protocol } from "../src/games/snake/protocol.ts";
const digest = (s) =>
  crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
const purge = (db) =>
  db
    .prepare("DELETE FROM inbox WHERE created < ?")
    .bind(Date.now() - 30 * 86400000)
    .run();
async function read(req) {
  const reader = req.body?.getReader();
  if (!reader) throw Error();
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  let total = 0,
    input = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((total += value.byteLength) > 200000) {
      await reader.cancel();
      throw Error();
    }
    input += utf8.decode(value, { stream: true });
  }
  return communityDraft(JSON.parse(input + utf8.decode()), protocol);
}
export default {
  async scheduled(_, env) {
    await purge(env.DB);
    await expireTraffic(env.DB);
  },
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    const headers = new Headers({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    function send(status, data) {
      return Response.json(data, { status, headers });
    }
    const denied = () => send(403, { error: "Access denied." });
    try {
      if (
        !env.INBOX_TOKEN ||
        env.INBOX_TOKEN.length < 32 ||
        !env.DB ||
        !env.LIMIT
      )
        return send(503, { error: "Inbox not configured." });
      if (path.startsWith("/views/"))
        return await countPage(req, env, path.slice(7));
      if (path === "/submissions") {
        if (!env.INBOX_ORIGIN || req.headers.get("Origin") !== env.INBOX_ORIGIN)
          return denied();
        headers.set("Access-Control-Allow-Origin", env.INBOX_ORIGIN);
        headers.set("Access-Control-Allow-Methods", "POST");
        headers.set("Access-Control-Allow-Headers", "Content-Type");
        if (req.method === "OPTIONS")
          return new Response(null, { status: 204, headers });
        if (
          req.method !== "POST" ||
          req.headers.get("Content-Type") !== "application/json"
        )
          return send(405, {});
        const { success } = await env.LIMIT.limit({
          key: req.headers.get("CF-Connecting-IP") || "local",
        });
        if (!success)
          return send(429, { error: "Too many submissions. Wait one minute." });
        let draft;
        try {
          draft = await read(req);
        } catch {
          return send(400, {
            error:
              "Invalid submission. Check the file size and current prompt.",
          });
        }
        const payload = JSON.stringify(draft),
          id = crypto.randomUUID();
        const key = Array.from(new Uint8Array(await digest(payload)), (x) =>
          x.toString(16).padStart(2, "0"),
        ).join("");
        const result = await env.DB.prepare(
          "INSERT OR IGNORE INTO inbox(id,created,payload,digest) SELECT ?,?,?,? WHERE (SELECT count(*) FROM inbox)<500",
        )
          .bind(id, Date.now(), payload, key)
          .run();
        return result.meta.changes
          ? send(201, { id })
          : send(409, { error: "Duplicate submission or inbox full." });
      }
      if (
        req.headers.has("Origin") ||
        !crypto.subtle.timingSafeEqual(
          await digest(req.headers.get("Authorization") || ""),
          await digest("Bearer " + env.INBOX_TOKEN),
        )
      )
        return denied();
      if (req.method === "GET" && path === "/traffic")
        return send(200, await trafficReport(env.DB));
      if (req.method === "GET" && path === "/review") {
        const { results } = await env.DB.prepare(
          "SELECT id,payload FROM inbox ORDER BY created,id LIMIT 10",
        ).all();
        return send(
          200,
          results.map((r) => ({ id: r.id, draft: JSON.parse(r.payload) })),
        );
      }
      if (req.method === "DELETE" && /^\/review\/[a-f0-9-]{36}$/.test(path)) {
        await env.DB.prepare("DELETE FROM inbox WHERE id=?")
          .bind(path.slice(8))
          .run();
        return send(200, { ok: true });
      }
      return send(404, {});
    } catch {
      return send(503, { error: "Inbox unavailable." });
    }
  },
};
