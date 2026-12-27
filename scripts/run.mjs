// Forward the npm command to this checkout's Node without changing PATH.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { runtimePath } from "./runtime.mjs";
const args = process.argv.slice(2);
const rulesOnly =
  args.includes("--test") &&
  args.includes("tests/snake.test.mjs") &&
  !args.includes("tests/league.test.mjs");
const runner =
  rulesOnly && !existsSync("runtime/node_modules")
    ? process.execPath
    : runtimePath();
if (!existsSync(runner)) throw Error("Run npm run setup in this folder first.");
const result = spawnSync(runner, args, { stdio: "inherit", windowsHide: true });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
