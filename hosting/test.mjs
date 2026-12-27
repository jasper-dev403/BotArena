import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { protocol } from "../src/games/snake/protocol.ts";
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const cfg = JSON.parse(read("wrangler.json")),
  token = randomUUID();
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: "test",
        modules: true,
        script: read(".wrangler/build/worker.js"),
        compatibilityDate: cfg.compatibility_date,
        bindings: { ...cfg.vars, INBOX_TOKEN: token },
        d1Databases: ["DB"],
        ratelimits: {
          LIMIT: { namespace_id: "7101", simple: cfg.ratelimits[0].simple },
        },
      },
    ],
  }),
);
try {
  const db = await mf.getD1Database("DB");
  for (const sql of read("schema.sql").split(";"))
    if (sql.trim()) await db.prepare(sql.trim()).run();
  const call = (path, options) =>
    mf.dispatchFetch("https://test.invalid/" + path, options);
  const headers = {
    Origin: cfg.vars.INBOX_ORIGIN,
    "Content-Type": "application/json",
  };
  const admin = { Authorization: "Bearer " + token };
  const data = {
    format: "botarena-1",
    game: "snake",
    version: protocol.version,
    name: "Example",
    generation: "",
    kind: "standard",
    standardPrompt: protocol.prompt,
    customPrompt: "",
    source: protocol.template,
    share: false,
    official: true,
  };
  const post = { method: "POST", headers, body: JSON.stringify(data) };
  assert.equal(
    (await call("submissions", { method: "OPTIONS", headers })).status,
    204,
  );
  assert.equal(
    (
      await call("submissions", {
        ...post,
        headers: { ...headers, Origin: "https://other.example" },
      })
    ).status,
    403,
  );
  assert.equal(
    (await call("submissions", { ...post, body: "{}" })).status,
    400,
  );
  const receipt = await call("submissions", post);
  assert.equal(receipt.status, 201);
  const { id } = await receipt.json();
  assert.equal((await call("submissions", post)).status, 409);
  assert.equal((await call("review")).status, 403);
  assert.equal(
    (await call("review", { headers: { ...headers, ...admin } })).status,
    403,
  );

  const view = {
    method: "POST",
    headers: {
      Origin: headers.Origin,
      "User-Agent": "Mobile Safari",
      "CF-Connecting-IP": "192.0.2.1",
    },
  };
  assert.equal((await call("traffic")).status, 403);
  assert.equal(
    (await call("traffic", { headers: { ...admin, Origin: headers.Origin } }))
      .status,
    403,
  );
  assert.equal((await call("views/arena", { method: "POST" })).status, 403);
  assert.equal((await call("views/not-a-page", view)).status, 400);
  const report = async () =>
    await (await call("traffic", { headers: admin })).json();
  assert.equal(
    (
      await call("views/arena", {
        ...view,
        headers: { ...view.headers, "Sec-GPC": "1" },
      })
    ).status,
    204,
  );
  assert.deepEqual((await report()).counts, []);
  for (const page of ["arena", "arena", "leaderboard"])
    assert.equal((await call("views/" + page, view)).status, 204);
  const record = await report();
  assert.equal(record.counts.find((r) => r.label === "arena").n, 2);
  assert.equal(
    record.counts
      .filter((r) => r.kind === "device")
      .reduce((n, r) => n + r.n, 0),
    3,
  );
  assert.ok(!JSON.stringify(record).includes("192.0.2.1"));
  await db
    .prepare("INSERT INTO traffic_counts VALUES('2000-01-01','page','test',10)")
    .run();
  const { expireTraffic } = await import("./traffic.mjs");
  await expireTraffic(db);
  assert.equal(
    (
      await db
        .prepare(
          "SELECT COUNT(*) AS n FROM traffic_counts WHERE day='2000-01-01'",
        )
        .first()
    ).n,
    0,
  );
  const list = async () =>
    await (await call("review", { headers: admin })).json();
  const [item] = await list();
  assert.equal(item.id, id);
  assert.equal(item.draft.source, data.source);
  assert.equal(item.draft.official, undefined);
  assert.equal(
    (await call("review/" + id, { method: "DELETE", headers: admin })).status,
    200,
  );
  assert.deepEqual(await list(), []);
  for (let i = 0; i < 10; i++) await call("submissions", post);
  assert.equal((await call("submissions", post)).status, 429);
  console.log(
    "Worker and local D1 passed intake, review, deletion, duplicate and limit checks.",
  );
} finally {
  await mf.dispose();
}
