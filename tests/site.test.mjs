import test from "node:test";
import assert from "node:assert/strict";
import {
  destination,
  remote,
  site,
  origin,
  verifyOrigins,
} from "../scripts/site.mjs";
import { publicReadme } from "../scripts/public-readme.mjs";
import inbox from "../hosting/worker.mjs";

test("the push destination and Pages URL point to the same project", () => {
  assert.deepEqual(destination("Owner", "MyArena"), {
    remote: "https://github.com/Owner/MyArena.git",
    site: "https://owner.github.io/MyArena/",
    origin: "https://owner.github.io",
  });
  assert.throws(() => destination("bad/name", "arena"));
  assert.throws(() => destination("owner", "../private"));
  if (remote) assert.doesNotThrow(verifyOrigins);
  else assert.throws(verifyOrigins, /site:configure/);
});

test("README navigation stays under the project path", () => {
  const markdown = publicReadme({
    standings: [],
    models: [],
    matches: [],
    seeds: 3,
  });
  const links = Array.from(markdown.matchAll(/\]\(([^)]+)\)/g), (m) => m[1]);
  assert.ok(links.includes(site + "?page=leaderboard"));
  assert.ok(links.includes(site + "?page=submit"));
  for (const url of links.filter((x) => x.includes(".github.io")))
    assert.ok(url.startsWith(site));
});

test("the inbox accepts the current Pages origin and rejects lookalikes", async () => {
  const env = {
    INBOX_TOKEN: "x".repeat(64),
    DB: {},
    LIMIT: {},
    INBOX_ORIGIN: origin,
  };
  const check = (value) =>
    inbox.fetch(
      new Request("https://test.invalid/submissions", {
        method: "OPTIONS",
        headers: { Origin: value },
      }),
      env,
    );
  const res = await check(origin);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), origin);
  for (const other of [
    "https://former-owner.github.io",
    origin + ".example.org",
    "null",
  ]) {
    const denied = await check(other);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);
  }
});
