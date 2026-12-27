import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const run = promisify(execFile);
const pending = "Standings saved locally";
const sending = "Checking playable opponents and publishing results…";
const retry =
  "Standings saved locally. Practice or site update failed. Run npm run pages:results to retry.";
let publishing = false;
let queued = false;
export function pagesPending(detail) {
  return (
    detail === sending || (detail === pending && existsSync("work/auto-pages"))
  );
}
export async function publishResults(db, manual = false) {
  if (!manual && !existsSync("work/auto-pages")) return;
  const path = db.prepare("PRAGMA database_list").get().file;
  if (!path || resolve(path) !== resolve("work/league.sqlite")) return;
  const job = db
    .prepare(
      "SELECT token,detail FROM jobs WHERE game='snake' AND state='complete' AND done=total",
    )
    .get();
  if (!job || (!manual && ![pending, sending, retry].includes(job.detail)))
    return;
  if (publishing) {
    queued = true;
    return;
  }
  publishing = true;
  const update = (detail) => {
    if (db.isOpen)
      db.prepare(
        "UPDATE jobs SET detail=? WHERE game='snake' AND token=? AND state='complete'",
      ).run(detail, job.token);
  };
  try {
    update(sending);
    const { stdout } = await run(
      process.execPath,
      ["scripts/results-push.mjs", job.token],
      { windowsHide: true },
    );
    console.log(stdout);
    update(
      stdout.includes("0 changed files. Nothing uploaded.")
        ? "Practice opponents and GitHub results are up to date."
        : "Practice verified. GitHub Pages may take a few minutes to update.",
    );
    return true;
  } catch (error) {
    console.error(
      "GitHub results update failed.",
      error.stderr || error.message,
    );
    update(retry);
    return false;
  } finally {
    publishing = false;
    if (queued && db.isOpen) {
      queued = false;
      await publishResults(db);
    }
  }
}
