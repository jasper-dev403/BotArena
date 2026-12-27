import { DatabaseSync } from "node:sqlite";
import { database, snake } from "./selected.mjs";
import { runJob } from "./jobs.mjs";
import { publishResults } from "../server/pages.mjs";
import { claim, pauseNight } from "./night-job.mjs";
import { workerLimit } from "../src/workers.ts";

const args = process.argv.slice(2);
const check = args.includes("--check");
const lanes = args.filter((a) => a !== "--check");
const width = lanes.length ? Number(lanes[0]) : "adaptive";
if (
  lanes.length > 1 ||
  (width !== "adaptive" &&
    (!Number.isInteger(width) || width < 2 || width > workerLimit))
)
  throw Error("Usage: npm run overnight -- [--check] [2–" + workerLimit + "]");

// Only Windows supports the optional AC and stay-awake guard.
let power, execution;
if (process.platform === "win32") {
  const { default: koffi } = await import("koffi");
  const kernel = koffi.load("kernel32.dll");
  power = kernel.func("int GetSystemPowerStatus(void*)");
  execution = kernel.func("uint32_t SetThreadExecutionState(uint32_t)");
}
const data = Buffer.alloc(12);
const onAC = () => power && power(data) !== 0 && data[0] === 1;
const db = new DatabaseSync(database, { readOnly: check });
db.exec("PRAGMA busy_timeout=5000");
let timer,
  awake = false,
  token;
const row = () =>
  db
    .prepare("SELECT token,state,done,total,detail FROM jobs WHERE game=?")
    .get(snake.id);
function pause(reason) {
  if (token && pauseNight(db, snake, token, reason)) console.log(reason);
}
try {
  const job = row();
  if (job?.state !== "paused")
    throw Error(
      "Pause the tournament in Admin first. This command only resumes a paused run.",
    );
  console.log(
    job.done +
      "/" +
      job.total +
      " saved · " +
      (job.total - job.done) +
      " remaining · " +
      width +
      " workers",
  );
  if (!power)
    console.log(
      "Power monitoring is unavailable. Connect power and disable sleep for this run.",
    );
  else console.log(onAC() ? "AC power connected." : "Plug in before starting.");
  if (check) console.log("Read-only check. No run started.");
  else {
    if (power && !onAC()) throw Error("AC power is required.");
    if (execution && !execution(0x80000001))
      throw Error("Unable to prevent idle sleep.");
    awake = Boolean(execution);
    token = claim(db, snake, job.token);
    console.log(
      "Running. Keep this terminal open. Press Ctrl+C to pause. The display can turn off.",
    );
    process.on("SIGINT", () => pause("Paused from terminal."));
    let reported = job.done;
    timer = setInterval(() => {
      if (power && !onAC())
        return pause(
          "Paused because AC power was lost or could not be verified.",
        );
      const live = row();
      if (live?.token !== token || live.state !== "running") return;
      if (live.done !== reported) {
        reported = live.done;
        console.log(
          new Date().toLocaleTimeString(),
          reported + "/" + live.total,
        );
      }
    }, 3000);
    const result = await runJob(db, snake, token, width);
    const after = row();
    if (after?.token !== token)
      console.log("Stopped. Check Admin for the latest job status.");
    else if (result.error) throw Error(result.error);
    else {
      console.log("Finished.", after.done + "/" + after.total, "games saved.");
      await publishResults(db);
    }
  }
} finally {
  clearInterval(timer);
  if (awake) execution(0x80000000);
  pause("Overnight session ended.");
  db.close();
}
