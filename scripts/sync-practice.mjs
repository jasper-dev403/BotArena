import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

// Only the owner-run publication process calls this. Do not expose as a
// request handler or accept source text, credentials or a destination URL.
export function syncPractice(board, checkCurrent = () => {}) {
  function run(...args) {
    execFileSync(process.execPath, args, {
      windowsHide: true,
      stdio: "inherit",
      timeout: 240000,
    });
  }
  const ts = "--experimental-strip-types";
  run(ts, "scripts/practice-roster.mjs", "--ranked");
  const { entries } = JSON.parse(
    readFileSync("work/practice/staged.json", "utf8"),
  );
  const ids = entries.map((e) => e.id);
  const official = board.models
    .flatMap((m) => m.scripts.map((s) => s.id))
    .sort();
  assert.deepEqual(
    ids.map((id) => "script-" + id).sort(),
    official,
    "Practice roster differs from ranked models",
  );
  run(
    "hosting/cli.mjs",
    "deploy",
    "--config",
    "practice.json",
    "--dry-run",
    "--outdir",
    "../work/practice/build",
  );
  run("hosting/run-test.mjs", "practice");
  checkCurrent();
  run(ts, "hosting/practice-deploy.mjs", "--sync");
  const live = JSON.parse(readFileSync("work/practice/public.json", "utf8"));
  assert.equal(live.version, board.version);
  assert.deepEqual(live.ids, ids);
  return ids;
}
