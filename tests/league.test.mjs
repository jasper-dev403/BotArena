import { ratedBoard } from "../server/ratings.mjs";
import { control, status } from "../server/jobs.mjs";
import { runJob } from "../scripts/jobs.mjs";
import { automaticWorkers, workerLimit } from "../src/workers.ts";
import { prioritize } from "../scripts/schedule.mjs";
import { createTuner } from "../scripts/throughput.mjs";
import { manage } from "../server/manage.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import { openStore, saveScript, saveOfficial } from "../server/store.mjs";
import { board } from "../server/league.mjs";
import { publish } from "../scripts/league.mjs";
import { snake } from "../scripts/snake.mjs";
import { issue, gate } from "../server/auth.mjs";
import { install } from "../server/api.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

test("forecast reconciliation rejects a changed replay and cannot modify standings", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "arena-projection-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "work"));
  const db = openStore(join(cwd, "work", "league.sqlite"));
  try {
    publish(db, snake, { action: "initialize", revision: 0 });
    const { replay, ...game } = db
      .prepare(
        "SELECT a,b,seed,replay,outcome,reason,turns,failures FROM matches LIMIT 1",
      )
      .get();
    const before = board(db, snake).standings;
    const check = (hash) => {
      writeFileSync(
        join(cwd, "work", "forecast.json"),
        JSON.stringify({
          version: snake.version,
          revision: 1,
          label: "Demo",
          seeds: 3,
          seconds: 1,
          models: [{ name: "Demo", mean: 0, scripts: [] }],
          standings: [],
          results: [{ ...game, hash }],
        }),
      );
      return execFileSync(
        process.execPath,
        [resolve("scripts/forecast-check.mjs")],
        { cwd, encoding: "utf8", stdio: "pipe" },
      );
    };
    assert.match(
      check(createHash("sha256").update(gunzipSync(replay)).digest("hex")),
      /1 matching V8/,
    );
    assert.throws(
      () => check("different"),
      (error) =>
        error.status === 1 && error.stdout.includes("Mismatch detected"),
    );
    assert.deepEqual(board(db, snake).standings, before);
  } finally {
    db.close();
  }
});

const entry = { name: "Example", model: "Sample", source: snake.template };
function setup(t) {
  const db = openStore(":memory:");
  t.after(() => db.close());
  publish(db, snake, { action: "initialize", revision: 0 });
  const id = saveScript(db, snake, entry);
  const read = () => board(db, snake, true);
  const act = (action, extra = {}) =>
    publish(db, snake, { revision: read().revision, id, action, ...extra });
  return { id, db, act, read };
}
test("single-use terminal login, revocation and wrong credentials", (t) => {
  const db = openStore(":memory:");
  t.after(() => db.close());
  const auth = gate(db);
  const code = issue(db);
  assert.equal(auth.allowed(undefined), false);
  assert.equal(auth.login("bad"), null);
  const token = auth.login(code);
  assert.ok(auth.allowed("Bearer " + token));
  assert.equal(auth.login(code), null);
  auth.logout();
  assert.ok(!auth.allowed("Bearer " + token));
});
test("incremental approval preserves old fixtures and recalculates points, removal is reversible", (t) => {
  const { act, read } = setup(t);
  const before = read();
  assert.equal(before.entries[0].status, "pending");
  assert.equal(before.matches.length, 36);
  assert.equal(act("approve").played, 24);
  const after = read();
  assert.equal(after.matches.length, 60);
  assert.equal(after.profile.measured - before.profile.measured, 24);
  assert.ok(after.profile.bots.some((b) => b.heap > 0));
  assert.ok(
    before.matches.every((m) => after.matches.some((x) => x.id === m.id)),
  );
  assert.equal(
    after.standings.reduce((s, b) => s + b.points, 0),
    60,
  );
  assert.ok(after.standings.every((b) => b.wins + b.losses + b.draws === 24));
  assert.throws(() => act("approve"));
  assert.throws(() => act("remove", { revision: 1 }));
  assert.throws(() => act("tag", { official: true }));
  assert.ok(!read().standings.some((b) => b.official));
  assert.equal(act("remove").played, 0);
  assert.deepEqual(read().standings, before.standings);
  act("restore");
  assert.equal(read().entries[0].status, "pending");
  act("reject");
  assert.equal(read().entries[0].status, "rejected");
});
test("invalid opening decision leaves the old board intact, settings trigger full scheduled run", (t) => {
  const { db, act, read } = setup(t);
  const id = saveScript(db, snake, {
    ...entry,
    source: "function decide(){return 42}",
  });
  const before = read();
  assert.throws(() => act("approve", { id }), /decision failed/);
  assert.deepEqual(read(), before);
  assert.throws(() => act("rebuild", { seeds: 0 }));
  assert.equal(act("rebuild", { seeds: 1 }).played, 12);
  assert.equal(read().profile.measured, 12);
});
test("owner routes, pending scripts and historical runs are inaccessible from public API", async (t) => {
  const { db, id } = setup(t);
  let handler;
  install(
    {
      middlewares: {
        use(_, fn) {
          handler = fn;
        },
      },
    },
    [{ ...snake, botIds: snake.builtins.map((b) => b.id) }],
    db,
  );
  async function send(path, data, token) {
    let status, result;
    const req = {
      method: data ? "POST" : "GET",
      url: "/snake/" + path,
      headers: {
        host: "localhost",
        "x-botarena": "local",
        "content-type": "application/json",
        authorization: "Bearer " + token,
      },
      socket: { remoteAddress: "127.0.0.1" },
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(JSON.stringify(data));
      },
    };
    await handler(req, {
      writeHead(n) {
        status = n;
      },
      end(text) {
        result = JSON.parse(text);
      },
    });
    return { status, result };
  }
  assert.equal((await send("admin")).status, 401);
  assert.equal((await send("admin", { action: "approve", id })).status, 401);
  assert.equal((await send("scripts/" + id)).status, 404);
  assert.equal((await send("runs", { ids: [id] })).status, 404);
  assert.equal(
    (await send("practice", { players: ["script-" + id, "flood"], seed: 1 }))
      .status,
    400,
  );
  assert.deepEqual((await send("overview")).result.scripts, []);
  const { token } = (await send("login", { code: issue(db) })).result;
  assert.equal(
    (await send("scripts/" + id, undefined, token)).result.source,
    entry.source,
  );
  assert.equal(
    (await send("admin", undefined, token)).result.entries.length,
    1,
  );
  assert.equal((await send("admin/job")).status, 401);
  publish(db, snake, { action: "approve", revision: 1, id });
  assert.equal((await send("scripts/" + id)).status, 404);
  const fixture = board(db, snake).matches.find((m) => m.a === "script-" + id);
  const players = async () =>
    (await send("matches/" + fixture.id)).result.players;
  assert.deepEqual((await players())[0], {
    id: "script-" + id,
    name: entry.name,
  });
  assert.ok((await players())[1].source);
  const shared = saveScript(db, snake, {
    name: "Shared",
    source: entry.source,
    kind: "custom",
    customPrompt: "secret",
    share: true,
  });
  publish(db, snake, { action: "approve", revision: 2, id: shared });
  assert.deepEqual((await send("scripts/" + shared)).result, {
    source: entry.source,
  });
  const m = board(db, snake).matches.find((m) => m.a === "script-" + shared);
  const sharedPlayer = async () =>
    (await send("matches/" + m.id)).result.players[0];
  assert.deepEqual(await sharedPlayer(), {
    id: "script-" + shared,
    name: "Shared",
    source: entry.source,
  });
  assert.equal(
    (await send("admin", { action: "hide", revision: 3, id: shared }, token))
      .status,
    200,
  );
  assert.equal((await sharedPlayer()).source, undefined);
  const officialRequest = {
    action: "saveOfficial",
    name: "Example model",
    outputs: [{ slot: 1, source: entry.source }],
  };
  assert.equal((await send("admin", officialRequest)).status, 401);
  assert.equal(
    (await send("admin", { action: "tag", official: true, id }, token)).status,
    400,
  );
  const draft = (await send("admin", officialRequest, token)).result.ids[0];
  assert.equal((await send("scripts/" + draft)).status, 404);
  const forged = await send("scripts", {
    ...entry,
    name: "Test",
    generation: "Different",
    slot: 1,
    official: true,
    label: "Example model",
    action: "saveOfficial",
  });
  const row = board(db, snake, true).entries.find(
    (e) => e.id === forged.result.id,
  );
  assert.equal(row.official, 0);
  assert.equal(row.slot, null);
  assert.equal(
    (
      await send(
        "admin",
        {
          action: "rankModel",
          id: row.id,
          revision: board(db, snake).revision,
        },
        token,
      )
    ).status,
    400,
  );
  await send("admin", { action: "logout" }, token);
  assert.equal((await send("admin", undefined, token)).status, 401);
});

function saveSet(db, slots = [1, 2, 3], source = snake.template) {
  return saveOfficial(db, snake, {
    name: "Example model",
    outputs: slots.map((slot) => ({ slot, source })),
  }).ids;
}
test("official drafts are atomic, private, and cannot cross submission queues", (t) => {
  const { db, id, read, act } = setup(t);
  assert.throws(() => saveSet(db, [1, 1]));
  assert.equal(read().entries.length, 1);
  const [first] = saveSet(db, [1]);
  assert.throws(() => saveSet(db, [1]));
  assert.throws(
    () => control(db, snake, { action: "rankModel", id: first, revision: 1 }),
    /all three/,
  );
  assert.throws(() =>
    control(db, snake, { action: "rankModel", id, revision: 1 }),
  );
  assert.throws(() => act("approve", { id: first }));
  const draft = read().entries[0];
  assert.equal(draft.kind, "standard");
  assert.equal(draft.shared, 0);
  assert.equal(draft.status, "pending");
  assert.equal(read().models.length, 0);
});
test("failed replacement leaves the previous model published", async (t) => {
  const { db, act, read, id } = setup(t);
  act("approve");
  db.prepare("UPDATE reviews SET official=1 WHERE entry=?").run(id);
  db.prepare("INSERT INTO verified_models VALUES(?,?)").run(
    id,
    "Example model",
  );
  const original = read().matches;
  const [bad] = saveSet(db, [1], "function decide(){return 5}");
  saveSet(db, [2, 3]);
  const start = (first) =>
    control(db, snake, {
      action: "rankModel",
      id: first,
      revision: read().revision,
    });
  const error = await runJob(db, snake, start(bad), 2);
  assert.match(error.error, /first decision/);
  assert.deepEqual(read().matches, original);
  assert.equal(read().models[0].scripts.length, 1);
  control(db, snake, { action: "cancel" });
  act("reject", { id: bad });
  const [fixed] = saveSet(db, [1]);
  const result = await runJob(db, snake, start(fixed), 2);
  assert.equal(result.played, 90, result.error);
  assert.equal(read().models[0].scripts.length, 3);
  assert.equal(read().entries.find((e) => e.id === id).status, "removed");
  assert.equal(read().matches.length, 126);
});
test("worker reads approved scripts and publishes to the same disk file across restarts", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "arena-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (data) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          "--no-node-snapshot",
          "--experimental-strip-types",
          resolve("scripts/tournament.mjs"),
          "league",
          JSON.stringify(data),
        ],
        { cwd: dir, windowsHide: true, encoding: "utf8" },
      ),
    );
  assert.equal(run({ action: "initialize", revision: 0 }).played, 36);
  const path = join(dir, "work", "league.sqlite");
  const first = openStore(path);
  const id = saveScript(first, snake, entry);
  const token = control(first, snake, { action: "approve", id, revision: 1 });
  first.close();
  const out = execFileSync(
    process.execPath,
    [
      "--no-node-snapshot",
      "--experimental-strip-types",
      resolve("scripts/tournament.mjs"),
      "job",
      token,
    ],
    { cwd: dir, windowsHide: true, encoding: "utf8" },
  );
  assert.equal(JSON.parse(out).played, 24, out);
  const second = openStore(path);
  try {
    assert.equal(board(second, snake).matches.length, 60);
    const [draft] = saveSet(second);
    const official = control(second, snake, {
      action: "rankModel",
      id: draft,
      revision: 2,
    });
    const batch = execFileSync(
      process.execPath,
      [
        "--no-node-snapshot",
        "--experimental-strip-types",
        resolve("scripts/tournament.mjs"),
        "job",
        official,
        "2",
      ],
      { cwd: dir, windowsHide: true, encoding: "utf8" },
    );
    assert.equal(JSON.parse(batch).played, 108, batch);
    assert.equal(board(second, snake).models[0].scripts.length, 3);
    assert.equal(board(second, snake).matches.length, 168);
  } finally {
    second.close();
  }
});
test("pause saves whole games, stale workers cannot publish, resume skips completed games", async (t) => {
  const { db, id, read } = setup(t);
  const cmd = (action) =>
    control(db, snake, { action, id, revision: 1, seeds: 1 });
  let calls = 0;
  const game = {
    ...snake,
    play(...args) {
      if (++calls === 2) cmd("pause");
      return snake.play(...args);
    },
  };
  const token = cmd("approve");
  await runJob(db, game, token);
  assert.equal(status(db, snake).done, 1);
  assert.equal(status(db, snake).state, "paused");
  assert.equal(read().matches.length, 36);
  const next = cmd("resume");
  await runJob(db, game, token);
  assert.equal(status(db, snake).state, "running");
  assert.equal((await runJob(db, game, next)).played, 24);
  assert.equal(calls, 25);
  assert.equal(status(db, snake).state, "complete");
  assert.equal(read().matches.length, 60);
  const rebuild = control(db, snake, {
    action: "rebuild",
    revision: 2,
    seeds: 1,
  });
  calls = 0;
  await runJob(db, game, rebuild);
  assert.equal(status(db, snake).total, 20);
  cmd("cancel");
  assert.equal(db.prepare("SELECT count(*) n FROM checkpoints").get().n, 0);
  assert.equal(read().matches.length, 60);
  assert.throws(() => cmd("resume"));
});
test("rename keeps fixtures, archive deletion redacts snapshots and retires the ID", (t) => {
  const { db, id, act, read } = setup(t);
  const edit = (action) =>
    manage(db, snake, {
      action,
      id,
      revision: read().revision,
      name: "Renamed",
    });
  act("approve");
  const before = read();
  edit("rename");
  assert.deepEqual(read().matches, before.matches);
  assert.equal(
    read().standings.find((b) => b.id === "script-" + id).name,
    "Renamed",
  );
  assert.throws(() => edit("delete"), /archived/);
  act("remove");
  edit("delete");
  assert.equal(read().entries.length, 0);
  for (const row of db.prepare("SELECT roster,standings FROM runs").all()) {
    const bot = JSON.parse(row.roster).find((b) => b.id === "script-" + id);
    if (bot) assert.deepEqual(bot, { id: "script-" + id, name: "Deleted bot" });
    assert.ok(!row.standings.includes(entry.name));
  }
  assert.ok(saveScript(db, snake, entry) > id);
});
test("a resumed rebuild cannot mix checkpoints with changed controller code", async (t) => {
  const { db, read } = setup(t);
  const token = control(db, snake, {
    action: "rebuild",
    seeds: 1,
    revision: 1,
  });
  await runJob(
    db,
    {
      ...snake,
      play(...args) {
        control(db, snake, { action: "pause" });
        return snake.play(...args);
      },
    },
    token,
  );
  const changed = {
    ...snake,
    builtins: snake.builtins.map((b) => ({
      ...b,
      source: b.source + " // edit",
    })),
  };
  const result = await runJob(
    db,
    changed,
    control(db, snake, { action: "resume" }),
  );
  assert.match(result.error, /code changed/);
  assert.equal(status(db, snake).state, "failed");
  assert.equal(read().revision, 1);
});
test("large rebuild publishes complete fixtures with final lengths and survives backup restore", async (t) => {
  const { backup } = await import("node:sqlite");
  const dir = mkdtempSync(join(tmpdir(), "arena-recovery-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { db, read } = setup(t);
  publish(db, snake, { action: "rebuild", revision: 1, seeds: 1 });
  for (let i = 0; i < 12; i++) {
    const id = saveScript(db, snake, {
      name: "Bot " + i,
      source: 'function decide(){return "up"}',
      generation: String(i),
    });
    const admit = control(db, snake, {
      action: "approve",
      id,
      revision: read().revision,
    });
    const result = await runJob(db, snake, admit);
    assert.equal(result.played, 2 * (4 + i), result.error);
  }
  const token = control(db, snake, {
    action: "rebuild",
    revision: read().revision,
    seeds: 1,
  });
  assert.equal((await runJob(db, snake, token)).played, 240);
  const b = read();
  assert.equal(b.standings.length, 16);
  assert.ok(b.standings.every((r) => r.wins + r.draws + r.losses === 30));
  assert.ok(
    b.matches.every(
      (m) => m.lengths.length === 2 && m.lengths.every((n) => n >= 3),
    ),
  );
  const path = join(dir, "restored.sqlite");
  await backup(db, path);
  const restored = openStore(path);
  try {
    assert.deepEqual(board(restored, snake, true), b);
  } finally {
    restored.close();
  }
});
test("legacy board cannot admit under changed rules until a complete rebuild", async (t) => {
  const { db, id, read } = setup(t);
  db.prepare("UPDATE runs SET version='snake-v2'").run();
  assert.throws(
    () => control(db, snake, { action: "approve", id, revision: 1 }),
    /Rebuild/,
  );
  const token = control(db, snake, {
    action: "rebuild",
    revision: 1,
    seeds: 1,
  });
  assert.equal((await runJob(db, snake, token)).played, 12);
  assert.equal(read().version, snake.version);
});
test("three outputs rank and archive as a group, excluding internal games from the mean", async (t) => {
  const { db, act, read } = setup(t);
  const [first] = saveSet(db, [1]);
  const rest = saveSet(db, [2, 3]);
  const token = control(db, snake, {
    action: "rankModel",
    id: first,
    revision: 1,
  });
  assert.equal(status(db, snake).total, 90);
  const result = await runJob(db, snake, token, 3);
  assert.equal(result.played, 90, result.error);
  const [model] = read().models;
  assert.equal(model.scripts.length, 3);
  assert.ok(model.scripts.every((s) => s.games === 24));
  assert.equal(
    model.mean,
    model.scripts.reduce((sum, s) => sum + s.score, 0) / 3,
  );
  assert.throws(() => act("clearBadge", { id: first }));
  act("remove", { id: first });
  assert.equal(read().matches.length, 36);
  for (const id of [first, ...rest]) act("restore", { id });
  assert.equal(
    read().entries.filter((e) => e.slot && e.status === "pending").length,
    3,
  );
});
test("extension preserves completed games and agrees with a full rebuild", async (t) => {
  const { db, read, act } = setup(t);
  act("approve");
  const before = read();
  const start = (seeds) =>
    control(db, snake, { action: "extend", revision: before.revision, seeds });
  for (const n of [2, 3, 3.5, 101]) assert.throws(() => start(n));
  const token = start(4);
  assert.equal(status(db, snake).total, 20);
  const result = await runJob(db, snake, token, 2);
  assert.equal(result.played, 20, result.error);
  const after = read();
  assert.equal(after.seeds, 4);
  assert.equal(after.matches.length, 80);
  assert.deepEqual(
    after.matches.filter((m) => m.seed < 3),
    before.matches,
  );
  const frames = () =>
    db
      .prepare(
        "SELECT a,b,seed,turns,outcome,reason,failures,replay FROM matches m JOIN fixtures f ON f.match=m.id JOIN league l ON l.run=f.run ORDER BY seed,a,b",
      )
      .all();
  const extended = frames();
  act("rebuild", { seeds: 4 });
  assert.deepEqual(frames(), extended);
  assert.deepEqual(read().standings, after.standings);
});
test("automatic concurrency reserves CPU capacity and caps at eight", () => {
  assert.deepEqual([1, 2, 6, 22].map(automaticWorkers), [1, 1, 5, 6]);
});
test("adaptive scheduling measures throughput, backs off and wakes all lanes at the end", () => {
  const t = createTuner(16, 0, 1000);
  let now = 0;
  for (const [checks, target] of [
    [100, 12],
    [200, 16],
    [160, 4],
    [85, 12],
    [50, 12],
    [50, 12],
    [50, 8],
  ]) {
    Atomics.add(t.gate, 1, checks);
    t.sample((now += 1000));
    assert.equal(Atomics.load(t.gate, 0), target);
  }
  t.hold(true);
  assert.equal(Atomics.load(t.gate, 0), 0);
  t.drain();
  assert.equal(Atomics.load(t.gate, 0), 0);
  t.hold(false);
  assert.equal(Atomics.load(t.gate, 0), 16);
});
test("hold keeps the job token and durable pause clears the hold on resume", (t) => {
  const { db, read } = setup(t);
  const cmd = (action) =>
    control(db, snake, { action, revision: read().revision, seeds: 3 });
  const token = cmd("rebuild");
  assert.throws(() => cmd("hold"));
  db.exec("UPDATE jobs SET spec=json_set(spec,'$.adaptive',json('true'))");
  cmd("hold");
  assert.equal(status(db, snake).held, true);
  assert.equal(db.prepare("SELECT token FROM jobs").get().token, token);
  cmd("continue");
  assert.equal(status(db, snake).held, false);
  cmd("hold");
  cmd("pause");
  cmd("resume");
  assert.equal(status(db, snake).held, undefined);
});
test("identical source uses existing games by seat and seed, rebuild stays independent", async (t) => {
  const { db, act, read } = setup(t);
  act("approve");
  const id = saveScript(db, snake, {
    ...entry,
    name: "Another",
    generation: "second",
  });
  let calls = 0;
  const game = {
    ...snake,
    play(...args) {
      calls++;
      return snake.play(...args);
    },
  };
  const result = await runJob(
    db,
    game,
    control(db, snake, { action: "approve", id, revision: read().revision }),
  );
  assert.equal(result.played, 30, result.error);
  assert.equal(calls, 6);
  const snapshot = () =>
    db
      .prepare(
        "SELECT a,b,seed,turns,outcome,reason,failures,replay FROM matches m JOIN fixtures f ON f.match=m.id JOIN league l ON l.run=f.run ORDER BY seed,a,b",
      )
      .all();
  const before = snapshot();
  const rebuild = control(db, snake, {
    action: "rebuild",
    revision: read().revision,
    seeds: 3,
  });
  const rebuilt = await runJob(db, snake, rebuild, "adaptive");
  assert.equal(rebuilt.played, 90, rebuilt.error);
  assert.deepEqual(snapshot(), before);
});
test("dispatch uses exact durations then ordered-pair averages for unseen seeds", () => {
  const a = { id: "a" },
    b = { id: "b" };
  const history = [10, 100].map((ms, seed) => ({ a: a.id, b: b.id, seed, ms }));
  const tasks = [0, 1, 2].map((seed) => ({ seed, a, b }));
  const queue = prioritize(tasks, history);
  assert.deepEqual(
    queue.map((t) => t.seed),
    [1, 2, 0],
  );
  assert.deepEqual(
    queue.map((t) => t.cost),
    [100, 55, 10],
  );
});
test("parallel and serial jobs produce identical seed order, results and replays", async (t) => {
  const { db, read, act } = setup(t);
  act("approve");
  const snapshot = () =>
    db
      .prepare(
        "SELECT m.seed,a,b,outcome,reason,turns,failures,replay FROM matches m JOIN fixtures f ON f.match=m.id JOIN league l ON l.run=f.run ORDER BY m.seed,m.a,m.b",
      )
      .all();
  const before = snapshot(),
    scores = read().standings;
  const start = () =>
    control(db, snake, {
      action: "rebuild",
      revision: read().revision,
      seeds: 3,
    });
  const pending = runJob(db, snake, start(), 2);
  control(db, snake, { action: "pause" });
  await pending;
  assert.equal(status(db, snake).state, "paused");
  const result = await runJob(
    db,
    snake,
    control(db, snake, { action: "resume" }),
    workerLimit,
  );
  assert.equal(result.played, 60, result.error);
  assert.deepEqual(read().standings, scores);
  assert.deepEqual(snapshot(), before);
});
test("a partial draft survives reopening and rejects Markdown without losing earlier slots", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "arena-slots-"));
  const path = join(dir, "test.sqlite");
  const first = openStore(path);
  publish(first, snake, { action: "initialize", revision: 0 });
  const [id] = saveSet(first, [1]);
  first.close();
  const db = openStore(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.throws(
    () =>
      saveSet(db, [2], "\x60\x60\x60js\n" + snake.template + "\n\x60\x60\x60"),
    /Markdown/,
  );
  assert.equal(board(db, snake, true).entries[0].id, id);
  saveSet(db, [2, 3]);
  assert.equal(board(db, snake, true).entries.length, 3);
  assert.equal(board(db, snake).models.length, 0);
  assert.equal(
    db.prepare("SELECT text FROM prompts WHERE entry=?").get(id).text,
    snake.prompt,
  );
});

test("selected drafts join a full rebuild atomically, with new seeds and no stale entries", async (t) => {
  const { db, read, id } = setup(t);
  const add = (name, slots = [1, 2, 3]) =>
    saveOfficial(db, snake, {
      name,
      outputs: slots.map((slot) => ({ slot, source: snake.template })),
    }).ids;
  const first = add("Alpha"),
    second = add("Beta"),
    spare = add("Gamma"),
    incomplete = add("Delta", [1]);
  const command = (draftIds) =>
    control(db, snake, {
      action: "rebuild",
      seeds: 1,
      draftIds,
      revision: read().revision,
    });
  for (const bad of [[id], first.slice(1), [...first, first[0]], incomplete])
    assert.throws(() => command(bad));
  const token = command([...first, ...second]);
  assert.equal(status(db, snake).total, 90);
  assert.equal(read().models.length, 0);
  control(db, snake, { action: "pause" });
  assert.ok((await runJob(db, snake, token)).error);
  assert.equal(read().models.length, 0);
  const resumed = control(db, snake, { action: "resume" });
  const result = await runJob(db, snake, resumed, 2);
  assert.equal(result.played, 90, result.error);
  const board = read();
  assert.equal(board.matches.length, 90);
  assert.equal(board.seeds, 1);
  assert.deepEqual(board.models.map((m) => m.name).sort(), ["Alpha", "Beta"]);
  assert.ok(
    board.entries
      .filter((e) => spare.includes(e.id))
      .every((e) => e.status === "pending"),
  );
  assert.equal(
    board.matches.filter(
      (m) => m.a.startsWith("script-") && m.b.startsWith("script-"),
    ).length,
    30,
  );
  const replacement = add("Alpha");
  const incremental = control(db, snake, {
    action: "rankModel",
    draftIds: [...replacement, ...spare],
    revision: board.revision,
  });
  assert.equal(status(db, snake).total, 114);
  const published = await runJob(db, snake, incremental);
  assert.equal(published.played, 114, published.error);
  assert.equal(read().matches.length, 156);
  assert.ok(
    read()
      .entries.filter((e) => first.includes(e.id))
      .every((e) => e.status === "removed"),
  );
  assert.equal(read().models.length, 3);
});
test("a bad draft cannot publish part of a combined rebuild", async (t) => {
  const { db, read } = setup(t);
  const ids = saveSet(db, [1, 2, 3], "function decide(){return 0}");
  const old = read();
  const result = await runJob(
    db,
    snake,
    control(db, snake, {
      action: "rebuild",
      seeds: 1,
      revision: old.revision,
      draftIds: ids,
    }),
  );
  assert.match(result.error, /first decision/);
  assert.deepEqual(read(), old);
});

test("adding a model on resume keeps checkpoints and schedules cross-model games", async (t) => {
  const { db, read } = setup(t);
  const ids = saveSet(db);
  const more = saveOfficial(db, snake, {
    name: "Other",
    outputs: [1, 2, 3].map((slot) => ({ slot, source: snake.template })),
  }).ids;
  const start = control(db, snake, {
    action: "rankModel",
    id: ids[0],
    revision: 1,
  });
  let calls = 0;
  const game = {
    ...snake,
    play(...args) {
      if (++calls === 2) control(db, snake, { action: "pause" });
      return snake.play(...args);
    },
  };
  await runJob(db, game, start);
  assert.equal(status(db, snake).done, 1);
  assert.throws(() =>
    control(db, snake, { action: "resume", draftIds: ids, revision: 1 }),
  );
  assert.equal(status(db, snake).state, "paused");
  const next = control(db, snake, {
    action: "resume",
    draftIds: more,
    revision: 1,
  });
  assert.equal(status(db, snake).done, 1);
  assert.equal(status(db, snake).total, 234);
  const result = await runJob(db, game, next);
  assert.equal(result.played, 234, result.error);
  assert.equal(calls, 235);
  assert.equal(read().models.length, 2);
  assert.equal(read().matches.length, 270);
});

test("owner login lasts three hours and the code still expires at five minutes", (t) => {
  const db = openStore(":memory:");
  t.after(() => db.close());
  let now = 10000;
  t.mock.method(Date, "now", () => now);
  const auth = gate(db),
    expired = issue(db);
  now += 300000;
  assert.equal(auth.login(expired), null);
  const header = "Bearer " + auth.login(issue(db));
  now += 10800000 - 1;
  assert.ok(auth.allowed(header));
  now++;
  assert.equal(auth.allowed(header), false);
});
test("batch Elo is centered and independent of fixture order and model self-play", () => {
  const rows = ["a", "b", "c", "d"].map((id) => ({ id }));
  const models = [{ scripts: [rows[0], rows[1]] }, { scripts: [rows[2]] }];
  const games = [
    { a: "a", b: "c", outcome: "player1", seed: 0 },
    { a: "b", b: "d", outcome: "draw", seed: 0 },
    { a: "c", b: "a", outcome: "player2", seed: 1 },
  ];
  const run = (ms) => ratedBoard(rows, models, ms);
  const result = run(games);
  assert.deepEqual(result, run([...games].reverse()));
  assert.deepEqual(
    result.models,
    run([...games, { a: "a", b: "b", outcome: "player2", seed: 1 }]).models,
  );
  assert.deepEqual(
    result.standings.map((r) => r.elo),
    [1436, 1200, 964, 1200],
  );
  assert.equal(result.models[0].elo + result.models[1].elo, 2400);
  assert.deepEqual(
    ratedBoard(rows, [], []).standings.map((r) => r.elo),
    [1200, 1200, 1200, 1200],
  );
});

test("rejecting unrelated imports preserves a job, its revision and quarantine", (t) => {
  const { id, db, read } = setup(t);
  const revision = read().revision;
  const reject = (id) =>
    manage(db, snake, { action: "rejectPending", revision, id });
  control(db, snake, { action: "approve", id, revision });
  for (const state of ["running", "paused", "failed"]) {
    db.prepare("UPDATE jobs SET state=?").run(state);
    const imported = saveScript(
      db,
      snake,
      { ...entry, name: state, source: entry.source + "//" + state },
      true,
    );
    const before = db.prepare("SELECT * FROM jobs").get();
    assert.throws(() => reject(id), /unfinished tournament/);
    reject(imported);
    const bot = read().entries.find((e) => e.id === imported);
    assert.equal(bot.status, "rejected");
    assert.equal(bot.quarantined, true);
    assert.throws(() => reject(imported), /Refresh/);
    assert.deepEqual(db.prepare("SELECT * FROM jobs").get(), before);
    assert.equal(read().revision, revision);
  }
  control(db, snake, { action: "resume" });
  assert.equal(status(db, snake).approvingId, id);
});

import { claim, pauseNight } from "../scripts/night-job.mjs";
test("overnight claim requires a matching paused job and cannot interrupt another session", async (t) => {
  const { id, db, read } = setup(t);
  const revision = read().revision;
  const first = control(db, snake, { action: "approve", id, revision });
  assert.throws(() => claim(db, snake, first));
  const paused = control(db, snake, { action: "pause" });
  const token = claim(db, snake, paused);
  assert.throws(() => claim(db, snake, paused));
  assert.ok(pauseNight(db, snake, token, "Battery"));
  const next = control(db, snake, { action: "resume" });
  assert.equal(pauseNight(db, snake, token, "Battery"), false);
  assert.equal(status(db, snake).state, "running");
  assert.ok(pauseNight(db, snake, next, "Stopped"));
  const latest = claim(
    db,
    snake,
    db.prepare("SELECT token FROM jobs").get().token,
  );
  const result = await runJob(db, snake, latest, 2);
  assert.equal(result.error, undefined);
  assert.equal(read().revision, revision + 1);
});
