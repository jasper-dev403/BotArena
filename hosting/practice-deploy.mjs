// Run after testing the private bundle. No inbox credentials are sent to this Worker.
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { verifyOrigins } from "../scripts/site.mjs";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { protocol } from "../src/games/snake/protocol.ts";
const dir = "work/practice/";
const report = dir + "last-deploy.jsonl";
const sync = process.argv.includes("--sync");
verifyOrigins();
const previous = existsSync(dir + "public.json")
  ? JSON.parse(readFileSync(dir + "public.json", "utf8"))
  : { ids: [] };
const { revision, entries } = JSON.parse(
  readFileSync(dir + "staged.json", "utf8"),
);
const expected = entries.map((e) => e.id);
const site = JSON.parse(readFileSync("hosting/practice.json")).vars.SITE;
const knownHost = previous.origin;
let deploy = !process.argv.includes("--verify-only");
if (sync) {
  if (
    !/^https:\/\/botarena-practice\.[a-z0-9-]+\.workers\.dev$/.test(
      knownHost,
    ) ||
    readFileSync("work/auto-practice", "utf8").trim() !== knownHost
  )
    throw Error("Automatic practice requires the configured free Worker.");
  const response = await fetch(knownHost + "/roster", {
    headers: { Origin: site },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Practice roster unavailable");
  const current = await response.json();
  deploy =
    current.revision !== revision ||
    current.version !== protocol.version ||
    JSON.stringify(current.ids) !== JSON.stringify(expected);
}
if (deploy) {
  if (!sync && !process.argv.includes("--confirmed-free"))
    throw Error(
      "Check Workers Free in the Cloudflare dashboard before using --confirmed-free.",
    );
  const path = dir + "wrangler-" + randomBytes(12).toString("hex") + ".jsonl";
  const cmd = spawnSync(
    process.execPath,
    ["hosting/cli.mjs", "deploy", "--config", "practice.json"],
    {
      stdio: "inherit",
      env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: resolve(path) },
    },
  );
  if (cmd.status !== 0)
    throw Error(
      "Practice deployment failed. Check Wrangler login and account.",
    );
  writeFileSync(report, readFileSync(path));
}
const target = readFileSync(report, "utf8")
  .trim()
  .split(/\r?\n/)
  .map((s) => JSON.parse(s))
  .findLast((x) => x.type === "deploy" && x.worker_name === "botarena-practice")
  ?.targets.find((s) =>
    /^https:\/\/botarena-practice\.[a-z0-9-]+\.workers\.dev\/?$/.test(s),
  );
if (!target) throw Error("No practice address in deployment report.");
const origin = new URL(target).origin;
if (sync && origin !== knownHost) throw Error("Unexpected practice host");
const headers = {
  Origin: site,
  "Content-Type": "application/json",
};
const added = expected.filter((id) => !previous.ids.includes(id));
const verify = new Set(added.length ? added.slice(0, 9) : [expected[0]]);
for (let i = 0; i < 12; i++) {
  try {
    const res = await fetch(origin + "/roster", {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    const { ids, version, revision: liveRevision } = await res.json();
    if (
      !res.ok ||
      res.headers.get("access-control-allow-origin") !== headers.Origin ||
      version !== protocol.version ||
      liveRevision !== revision ||
      JSON.stringify(ids) !== JSON.stringify(expected)
    )
      throw Error("Roster or origin mismatch");
    for (const id of verify) {
      const move = await fetch(origin + "/move", {
        method: "POST",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          version,
          id,
          session: randomBytes(16).toString("hex"),
          seed: 10,
          direction: "up",
          tick: 0,
        }),
      });
      if (!move.ok || (await move.json()).tick !== 1)
        throw Error("Practice move failed with HTTP " + move.status);
      verify.delete(id);
    }
    function save(name, value) {
      writeFileSync(dir + name + ".tmp", JSON.stringify(value, null, 2));
      renameSync(dir + name + ".tmp", dir + name);
    }
    save("approved.json", entries);
    save("public.json", { origin, ids, version });
    console.log(
      "Verified",
      origin,
      ids.length,
      "scripts and a live move. Prepare Pages to enable challenges.",
    );
    process.exit(0);
  } catch (e) {
    console.log("Verification pending", e.message);
    await new Promise((r) => setTimeout(r, 5000));
  }
}
throw Error("Practice offline. Run npm run practice:verify before publishing.");
