import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(new URL(".", import.meta.url));
const node =
  process.platform === "win32"
    ? dir + "node_modules/node-win-x64/bin/node.exe"
    : process.execPath;
const args = process.argv.slice(2);
const result = spawnSync(
  node,
  ["node_modules/wrangler/bin/wrangler.js", ...args],
  {
    cwd: dir,
    env: {
      ...process.env,
      WRANGLER_HIDE_BANNER: "true",
      XDG_CONFIG_HOME: dir + ".wrangler/config",
      WRANGLER_SEND_METRICS: "false",
      WRANGLER_LOG_PATH: dir + ".wrangler/logs",
    },
    stdio: "inherit",
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
