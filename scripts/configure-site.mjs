import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { destination, remote } from "./site.mjs";
const [, , owner, repo] = process.argv;
const next = destination(owner, repo);
if (remote && remote !== next.remote && !process.argv.includes("--change"))
  throw Error(
    "Already configured for " +
      remote +
      ". For an intentional rename, append --change.",
  );
mkdirSync("work", { recursive: true });
for (const [name, key] of [
  ["practice.json", "SITE"],
  ["wrangler.json", "INBOX_ORIGIN"],
  ["production.json", "INBOX_ORIGIN"],
]) {
  const path = "hosting/" + name;
  if (name === "production.json" && !existsSync(path)) continue;
  const config = JSON.parse(readFileSync(path, "utf8"));
  config.vars[key] = next.origin;
  writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
}
writeFileSync("work/site.json", JSON.stringify({ owner, repo }) + "\n");
console.log("Configured", next.site, "locally. Nothing uploaded.");
