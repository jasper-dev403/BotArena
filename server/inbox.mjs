// Standalone intake process. No league connection, admin API or code execution.
import { createServer } from "node:http";
import { randomUUID, createHash, timingSafeEqual } from "node:crypto";
import { communityDraft } from "../src/community.ts";
import { protocol } from "../src/games/snake/protocol.ts";

const hash = (s) => createHash("sha256").update(s).digest();
export function inbox(db, origin, secret) {
  if (!secret || secret.length < 32 || new URL(origin).origin !== origin)
    throw Error(
      "Set an exact site origin and a private token of at least 32 characters.",
    );
  db.exec(
    "CREATE TABLE IF NOT EXISTS inbox (id TEXT PRIMARY KEY, created INTEGER NOT NULL, payload TEXT NOT NULL, digest BLOB UNIQUE)",
  );
  const rates = new Map();
  return createServer(
    { requestTimeout: 15000, headersTimeout: 10000 },
    async (req, res) => {
      function end(status, data) {
        res.writeHead(status, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        res.end(JSON.stringify(data));
      }
      try {
        if (req.url === "/submissions") {
          if (req.headers.origin !== origin)
            return end(403, { error: "Origin rejected." });
          res.setHeader("Access-Control-Allow-Origin", origin);
          res.setHeader("Access-Control-Allow-Methods", "POST");
          res.setHeader("Access-Control-Allow-Headers", "Content-Type");
          if (req.method === "OPTIONS") return end(204);
          if (
            req.method !== "POST" ||
            req.headers["content-type"] !== "application/json"
          )
            return end(405, {});
          const now = Date.now();
          for (const [ip, row] of rates) if (row.until <= now) rates.delete(ip);
          const ip = req.socket.remoteAddress;
          const rate = rates.get(ip) ?? { until: now + 60000, count: 0 };
          rates.set(ip, rate);
          if (++rate.count > 10)
            return end(429, { error: "Too many attempts. Wait one minute." });
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 200000)
              return end(413, { error: "Submission too large." });
            chunks.push(chunk);
          }
          let draft;
          try {
            draft = communityDraft(
              JSON.parse(Buffer.concat(chunks).toString()),
              protocol,
            );
          } catch {
            return end(400, {
              error: "Invalid submission. Refresh the site and check the form.",
            });
          }
          const payload = JSON.stringify(draft);
          const id = randomUUID();
          db.prepare("DELETE FROM inbox WHERE created<?").run(
            now - 30 * 86400000,
          );
          if (db.prepare("SELECT count(*) AS n FROM inbox").get().n >= 500)
            return end(503, { error: "Review queue is full." });
          const inserted = db
            .prepare("INSERT OR IGNORE INTO inbox VALUES(?,?,?,?)")
            .run(id, now, payload, hash(payload));
          return inserted.changes
            ? end(201, { id })
            : end(409, { error: "This submission is already queued." });
        }
        if (
          req.headers.origin ||
          !timingSafeEqual(
            hash(req.headers.authorization ?? ""),
            hash("Bearer " + secret),
          )
        )
          return end(403, {});
        if (req.method === "GET" && req.url === "/review") {
          const rows = db
            .prepare("SELECT id,payload FROM inbox ORDER BY created LIMIT 10")
            .all();
          return end(
            200,
            rows.map((r) => ({ id: r.id, draft: JSON.parse(r.payload) })),
          );
        }
        if (
          req.method === "DELETE" &&
          /^\/review\/[a-f0-9-]{36}$/.test(req.url)
        ) {
          db.prepare("DELETE FROM inbox WHERE id=?").run(req.url.slice(8));
          return end(200, { ok: true });
        }
        return end(404, {});
      } catch {
        return end(500, { error: "Inbox unavailable." });
      }
    },
  );
}
