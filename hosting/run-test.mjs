import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(new URL(".", import.meta.url));
const node = process.execPath;
const result = spawnSync(
  node,
  [process.argv[2] === "practice" ? "practice-test.mjs" : "test.mjs"],
  { cwd: dir, stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
