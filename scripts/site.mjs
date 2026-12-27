import { existsSync, readFileSync } from "node:fs";

export function destination(owner, repo) {
  if (
    typeof owner !== "string" ||
    !/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(owner) ||
    typeof repo !== "string" ||
    !/^[a-z0-9_-][a-z0-9._-]{0,99}$/i.test(repo) ||
    /\.github\.io$|\.git$/i.test(repo)
  )
    throw Error(
      "Use a GitHub username and a project repository name, not URLs.",
    );
  const origin = "https://" + owner.toLowerCase() + ".github.io";
  return {
    origin,
    site: origin + "/" + repo + "/",
    remote: "https://github.com/" + owner + "/" + repo + ".git",
  };
}
const file = new URL("../work/site.json", import.meta.url);
const config = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
export const { remote, origin, site } = config
  ? destination(config.owner, config.repo)
  : { remote: null, origin: "https://example.invalid", site: "./" };

export function verifyOrigins() {
  if (!remote)
    throw Error("Run npm run site:configure -- YOUR_USERNAME YOUR_REPO first.");
  for (const [name, key] of [
    ["practice.json", "SITE"],
    ["wrangler.json", "INBOX_ORIGIN"],
    ["production.json", "INBOX_ORIGIN"],
  ]) {
    const file = new URL("../hosting/" + name, import.meta.url);
    if (name === "production.json" && !existsSync(file)) continue;
    if (JSON.parse(readFileSync(file, "utf8")).vars?.[key] !== origin)
      throw Error(
        `Update ${key} in hosting/${name} to ${origin} before publishing.`,
      );
  }
}
