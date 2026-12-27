// Installs the pinned local runner. Cloud services are set up separately.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";

if (
  process.platform !== "win32" ||
  process.arch !== "x64" ||
  process.versions.node !== "22.16.0"
)
  throw Error(
    "The ranked server requires Windows x64 and Node.js 22.16.0 x64. See README.md.",
  );

const npm = process.env.npm_execpath;
if (!npm) throw Error("Run npm run setup from the project root.");
function install(dir, ...args) {
  console.log("Installing", dir);
  execFileSync(
    process.execPath,
    [
      npm,
      "ci",
      "--prefix",
      dir,
      "--prefer-offline",
      "--no-audit",
      "--no-fund",
      ...args,
    ],
    { stdio: "inherit", windowsHide: true },
  );
}
install(".");
install("screening", "--ignore-scripts");
mkdirSync("work/v8", { recursive: true });
for (const file of ["package.json", "package-lock.json"])
  copyFileSync("runtime/" + file, "work/v8/" + file);
install("work/v8");
execFileSync(
  process.execPath,
  ["--no-node-snapshot", "--experimental-strip-types", "scripts/guest.mjs"],
  { stdio: "inherit", windowsHide: true },
);
console.log("Runner verified. Start the local server with npm run dev.");
