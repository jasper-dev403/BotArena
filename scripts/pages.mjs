// Make a local, public-only history independent of the development repository.
// Publishing requires a separate explicit push to the owner's Pages repository.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { verifyOrigins } from "./site.mjs";
verifyOrigins();
const root = resolve("dist-spectator"),
  repo = resolve("work/pages.git");
const board = JSON.parse(
  readFileSync(resolve(root, "data/board.json"), "utf8"),
);
const files = new Set([
  "index.html",
  "README.md",
  ...[
    "engine.ts",
    "engine.test.mjs",
    "rules.test.mjs",
    "ratings.test.mjs",
    "controllers.ts",
    "match.ts",
    "protocol.ts",
    "check.mjs",
    "ratings.mjs",
    "prompt.md",
    "starter.js",
    "quickjs-LICENSE.txt",
  ].map((f) => "benchmark/" + f),
  ".nojekyll",
  "data/board.json",
  ...board.matches.map((m) => "data/matches/" + m.id + ".bin"),
]);
for (const entry of readdirSync(root, {
  recursive: true,
  withFileTypes: true,
})) {
  if (entry.isDirectory()) continue;
  const path = resolve(entry.parentPath, entry.name)
    .slice(root.length + 1)
    .replaceAll("\\", "/");
  if (
    !entry.isFile() ||
    (!files.delete(path) && !/^assets\/[\w-]+\.(css|js|woff2?|wasm)$/.test(path))
  )
    throw Error("Unexpected site file " + path);
}
assert.equal(files.size, 0, "Incomplete export");
const run = (...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
execFileSync(process.execPath, [resolve(root, "benchmark/check.mjs")], {
  stdio: "inherit",
  windowsHide: true,
});
if (!existsSync(repo)) run("init", "--bare", "--initial-branch=main", repo);
const git = (...args) =>
  run(
    "--git-dir=" + repo,
    "--work-tree=" + root,
    "-c",
    "core.autocrlf=false",
    ...args,
  );
assert.equal(git("symbolic-ref", "HEAD"), "refs/heads/main");
git("add", "-f", "-A", "--", root);
const tree = git("write-tree");
const parent = git("for-each-ref", "--format=%(objectname)", "refs/heads/main");
if (!parent || git("rev-parse", parent + "^{tree}") !== tree) {
  const commit = git(
    "-c",
    "user.name=BotArena",
    "-c",
    "user.email=botarena@localhost",
    "commit-tree",
    tree,
    ...(parent ? ["-p", parent] : []),
    "-m",
    "Update Snake Duel site and results for " + board.matches.length + " games",
  );
  git("update-ref", "refs/heads/main", commit, parent);
}
console.log(
  "Local Pages snapshot",
  git("rev-parse", "--short", "main"),
  "with",
  board.matches.length,
  "matches. Nothing uploaded.",
);
