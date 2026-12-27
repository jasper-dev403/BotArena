import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { inbox } from "../server/inbox.mjs";
import { review } from "../server/review.mjs";
import { openStore } from "../server/store.mjs";
import { protocol as game } from "../src/games/snake/protocol.ts";
import { communityDraft } from "../src/community.ts";
import { listEntries } from "../server/league.mjs";
const draft = {
  format: "botarena-1",
  game: game.id,
  version: game.version,
  name: "Sample",
  source: game.template,
  generation: "",
  customPrompt: "",
  kind: "manual",
  share: false,
  official: true,
  slot: 1,
  model: "Fake",
};
test("community drafts validate sizes, sharing and prompt provenance", () => {
  const clean = communityDraft(draft, game);
  assert.equal(clean.official, undefined);
  assert.equal(clean.slot, undefined);
  for (const change of [
    { share: "false" },
    { version: "other" },
    { source: "é".repeat(17000) },
    { kind: "standard" },
    { name: "   " },
    { kind: "official" },
  ])
    assert.throws(() => communityDraft({ ...draft, ...change }, game));
  assert.equal(
    communityDraft(
      { ...draft, kind: "standard", standardPrompt: game.prompt },
      game,
    ).standardPrompt,
    game.prompt,
  );
});
test("intake, owner preview, pending import and acknowledgement are separate", async (t) => {
  const db = new DatabaseSync(":memory:"),
    league = openStore(":memory:");
  const origin = "https://example.org",
    secret = "a".repeat(40);
  const server = inbox(db, origin, secret);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  process.env.INBOX_URL = base;
  process.env.INBOX_TOKEN = secret;
  t.after(() => {
    server.close();
    db.close();
    league.close();
  });
  const submit = (value, from = origin) =>
    fetch(base + "/submissions", {
      method: "POST",
      headers: { origin: from, "content-type": "application/json" },
      body: JSON.stringify(value),
    });
  assert.equal((await submit(draft, "https://other.example")).status, 403);
  assert.equal(
    (await submit({ ...draft, source: "x".repeat(201000) })).status,
    413,
  );
  const receipt = await submit(draft);
  assert.equal(receipt.status, 201);
  const { id } = await receipt.json();
  assert.equal((await submit(draft)).status, 409);
  assert.equal((await fetch(base + "/review")).status, 403);
  const list = () => review(league, game, { action: "listCommunity" });
  const items = await list();
  assert.equal(items.length, 1);
  assert.equal(items[0].id, id);
  assert.equal(listEntries(league, game).length, 0);
  await review(league, game, {
    action: "importCommunity",
    draft: items[0].draft,
  });
  const [row] = listEntries(league, game);
  assert.equal(row.status, "pending");
  assert.equal(row.official, 0);
  assert.equal(row.shared, 0);
  assert.equal(row.slot, null);
  await assert.rejects(
    review(league, game, { action: "importCommunity", draft: items[0].draft }),
  );
  assert.equal((await list()).length, 1);
  await review(league, game, { action: "dismissCommunity", id });
  assert.deepEqual(await list(), []);
  for (let i = 0; i < 10; i++) await submit(draft);
  assert.equal((await submit(draft)).status, 429);
});

import { admission } from "../server/league.mjs";
import { submitted } from "../scripts/roundrobin.mjs";
import { screen } from "../server/screen.mjs";
test("file imports stay out of ranked admission, CLI and host V8 even after review", async (t) => {
  const db = openStore(":memory:");
  t.after(() => db.close());
  for (const [source, expected] of [
    [game.template, null],
    ['function decide(){return "no"}', "invalid"],
    ['function decide(){throw Error("broken")}', "error"],
    ["function decide(){while(true){}}", "interrupted"],
  ]) {
    const { id } = await review(db, game, {
      action: "importCommunity",
      draft: { ...draft, source },
    });
    const entries = listEntries(db, game);
    assert.equal(entries.find((e) => e.id === id).quarantined, true);
    assert.throws(() => admission(entries, id, game, false), /isolated review/);
    assert.throws(() => submitted(db, game, id), /isolated review/);
    const check = await screen(db, game, id);
    assert.equal(check.issue, expected);
    assert.equal(check.passed, expected ? 0 : 12);
    if (!expected || expected === "invalid") {
      const trial = await screen(db, game, id, { opponent: "flood", seed: 0 });
      assert.equal(trial.runs.length, 2);
      for (const run of trial.runs) {
        assert.equal(run.issue, expected);
        assert.equal(run.moves.length > 0, !expected);
      }
      assert.deepEqual(
        await screen(db, game, id, { opponent: "flood", seed: 0 }),
        trial,
      );
      await assert.rejects(
        screen(db, game, id, { opponent: "script-34", seed: 0 }),
        /baseline/,
      );
    }
    assert.throws(() => submitted(db, game, id), /isolated review/);
  }
});

import {
  rankCommunity,
  removeCommunity,
  verifyCommunityGame,
} from "../server/community-league.mjs";
import { board } from "../server/league.mjs";
import { saveScript as submitTest } from "../server/store.mjs";

test("community standings are independent, incremental, replayable and reversible", async (t) => {
  const db = openStore(":memory:");
  t.after(() => db.close());
  const add = (name, source) => submitTest(db, game, { name, source }, true);
  const a = add("East", game.template),
    b = add("North", 'function decide(){return "up"}');
  const signal = new AbortController().signal;
  const read = () => board(db, game);
  assert.equal((await rankCommunity(db, game, a, signal)).played, 24);
  assert.equal(read().community.length, 1);
  const original = read().community;
  const existing = db.prepare("select * from community_games").all();
  for (const row of existing) verifyCommunityGame(row);
  assert.throws(() => verifyCommunityGame({ ...existing[0], moves: "7" }));
  assert.equal((await rankCommunity(db, game, b, signal)).played, 30);
  assert.equal(read().community.length, 2);
  assert.equal(read().revision, 0);
  assert.deepEqual(read().standings, []);
  assert.ok(!JSON.stringify(read()).includes("function decide"));
  assert.throws(() => admission(listEntries(db, game), a, game, false));
  removeCommunity(db, game, b);
  assert.deepEqual(read().community, original);
  assert.deepEqual(db.prepare("select * from community_games").all(), existing);
  assert.equal(listEntries(db, game).find((e) => e.id === b).quarantined, true);
  const broken = add("Broken", 'function decide(){return "north"}');
  await assert.rejects(rankCommunity(db, game, broken, signal));
  assert.deepEqual(read().community, original);
  const cancel = new AbortController();
  await assert.rejects(
    rankCommunity(
      db,
      game,
      add("West", 'function decide(){return "left"}'),
      cancel.signal,
      (n) => {
        if (n === 1) cancel.abort();
      },
    ),
  );
  assert.deepEqual(db.prepare("select * from community_games").all(), existing);
});
