import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { runtimePath, runtimeVersion } from "./runtime.mjs";

const npm = process.env.npm_execpath;
if (!npm) throw Error("Run npm run setup from the project root.");
const runner = runtimePath();
if (
  existsSync("work/league.sqlite") &&
  existsSync("work/v8/node_modules/isolated-vm")
)
  throw Error(
    "This folder has a legacy benchmark. Use a fresh clone for the portable runner to keep results separate.",
  );
function install(dir, executable = runner) {
  console.log("Installing", dir);
  execFileSync(
    executable,
    [
      npm,
      "ci",
      "--ignore-scripts",
      "--include=optional",
      "--include=dev",
      "--prefer-offline",
      "--no-audit",
      "--no-fund",
      "--loglevel=error",
    ],
    { cwd: dir, stdio: "inherit", windowsHide: true },
  );
}
if (process.argv.includes("--hosting")) {
  if (!existsSync(runner))
    throw Error("Run npm run setup before installing hosting tools.");
  install("hosting");
  console.log("Hosting tools installed. No services deployed.");
  process.exit(0);
}
install("runtime", process.execPath);
if (!existsSync(runner))
  throw Error(
    "npm did not install the local Node package. Check network access and optional dependencies.",
  );
execFileSync(
  runner,
  [
    "-e",
    "require('node:assert/strict').equal(process.versions.node,'" +
      runtimeVersion +
      "'); process.threadCpuUsage()",
  ],
  { stdio: "inherit", windowsHide: true },
);
install(".");
install("screening");
execFileSync(
  runner,
  [
    "--no-node-snapshot",
    "--input-type=module",
    "-e",
    'import {guest} from "./scripts/guest.mjs";const bot=guest(\'function decide(){return "up"}\');try{if(bot.choose({})!=="up") throw Error("Runner verification failed")}finally{bot.close()}',
  ],
  { stdio: "inherit", windowsHide: true },
);
console.log(
  "Verified BotArena Node " +
    runtimeVersion +
    " on " +
    process.platform +
    " " +
    process.arch +
    ". Run npm run dev.",
);
