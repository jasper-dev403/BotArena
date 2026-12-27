import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
const work = fileURLToPath(new URL("../work/", import.meta.url));
export function deploymentOrigin(report) {
  const deployment = readFileSync(report, "utf8")
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
    .findLast(
      (row) => row.type === "deploy" && row.worker_name === "botarena-inbox",
    );
  const url = deployment?.targets?.find(
    (t) =>
      typeof t === "string" &&
      /^https:\/\/botarena-inbox\.[a-z0-9-]+\.workers\.dev\/?$/.test(t),
  );
  if (!url) throw Error("No BotArena address in the deployment report.");
  return new URL(url).origin;
}
export async function verify(report) {
  const origin = deploymentOrigin(report);
  const token = readFileSync(join(work, "inbox-token"), "utf8").trim();
  if (!/^[0-9a-f]{64}$/.test(token)) throw Error("Invalid local token.");
  console.log("Checking", origin);
  const deadline = Date.now() + 180000;
  let last = "";
  do {
    try {
      const response = await fetch(origin + "/review", {
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok && Array.isArray(await response.json())) {
        writeFileSync(join(work, "inbox-origin"), origin);
        console.log(
          "Owner inbox verified. Restart the development server before opening Review.",
        );
        return;
      }
      last = "HTTP " + response.status;
    } catch (e) {
      last = e.cause?.code ?? e.name;
    }
    if (Date.now() >= deadline) break;
    console.log(last + " — retrying in 15 seconds.");
    await new Promise((resolve) => setTimeout(resolve, 15000));
  } while (true);
  throw Error(
    "Inbox verification failed (" +
      last +
      "). Retry with npm run inbox:verify. No redeployment needed.",
  );
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const reports = readdirSync(work)
    .filter((n) => /^deployment-[a-f0-9]+\.jsonl$/.test(n))
    .map((n) => join(work, n))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!reports.length)
    throw Error("No deployment report. Run npm run inbox:setup first.");
  await verify(reports[0]);
}
