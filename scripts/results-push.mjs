import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { syncPractice } from "./sync-practice.mjs";
import { basename, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { remote, verifyOrigins } from "./site.mjs";

verifyOrigins();
const repo = resolve("work/pages.git");
const root = mkdtempSync(resolve("work/pages-results-"));
const db = new DatabaseSync("work/league.sqlite", { readOnly: true });
const env = {
  ...process.env,
  GIT_INDEX_FILE: resolve(root, "index"),
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "Never",
};
function git(...args) {
  return execFileSync(
    "git",
    [
      "--git-dir=" + repo,
      "--work-tree=" + root,
      "-c",
      "core.autocrlf=false",
      ...args,
    ],
    {
      cwd: root,
      env,
      windowsHide: true,
      encoding: "utf8",
      timeout: 120000,
    },
  ).trim();
}
function revision() {
  const row = db
    .prepare(
      "SELECT revision FROM league JOIN jobs USING(game) WHERE game='snake' AND state='complete' AND done=total AND token=?",
    )
    .get(process.argv[2]);
  assert.ok(row, "Tournament is no longer current");
  return row.revision;
}
try {
  const expected = revision();
  const parent = git("rev-parse", "refs/heads/main");
  const check = process.argv.includes("--check");
  // Avoid publishing a pending local site release with the next tournament.
  if (!check)
    assert.equal(
      git("ls-remote", remote, "refs/heads/main").split(/\s/)[0],
      parent,
      "Local and public Pages history differ",
    );
  execFileSync(
    process.execPath,
    [
      "--no-node-snapshot",
      "--experimental-strip-types",
      "scripts/export.mjs",
      "--results-only",
      basename(root),
    ],
    { stdio: "inherit" },
  );
  execFileSync(process.execPath, [resolve(root, "benchmark/check.mjs")], {
    stdio: "inherit",
  });
  const board = JSON.parse(
    readFileSync(resolve(root, "data/board.json"), "utf8"),
  );
  assert.equal(board.revision, expected);
  git("read-tree", parent);
  git("add", "-f", "-A", "--", "data", "README.md", "benchmark");
  assert.equal(
    git("diff", "--cached", "--name-only", parent, "--", "benchmark"),
    "",
    "Publish changed benchmark code manually",
  );
  if (!check && existsSync("work/auto-practice")) {
    board.practiceIds = syncPractice(board, () =>
      assert.equal(revision(), expected),
    );
    writeFileSync(resolve(root, "data/board.json"), JSON.stringify(board));
    git("add", "-f", "--", "data/board.json");
  }
  const files = git("diff", "--cached", "--name-only", parent)
    .split("\n")
    .filter(Boolean);
  for (const file of files)
    assert.match(file, /^(README\.md|data\/(board\.json|matches\/\d+\.bin))$/);
  const tree = git("write-tree");
  assert.equal(revision(), expected);
  assert.equal(git("rev-parse", "refs/heads/main"), parent);
  if (check || !files.length)
    console.log(
      "Verified results.",
      files.length,
      "changed files. Nothing uploaded.",
    );
  else {
    const commit = git(
      "-c",
      "user.name=BotArena",
      "-c",
      "user.email=botarena@localhost",
      "commit-tree",
      tree,
      "-p",
      parent,
      "-m",
      "Update Snake Duel results for " + board.matches.length + " games",
    );
    git("push", remote, commit + ":refs/heads/main");
    git("update-ref", "refs/heads/main", commit, parent);
    console.log("Pushed verified results", commit);
  }
} finally {
  db.close();
  rmSync(root, { recursive: true, force: true });
}
