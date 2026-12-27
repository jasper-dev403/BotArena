import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { directions } from "../screening/decision.ts";
const root = fileURLToPath(new URL("../screening/", import.meta.url));

// No guest data is interpreted as a program by Node. Each seat gets an
// independent WASM image. A stalled or broken process voids the entire batch.
export function createSeat(source, signal) {
  const child = spawn(
    process.execPath,
    [
      "--permission",
      "--experimental-strip-types",
      "--allow-fs-read=" + root,
      "--max-old-space-size=64",
      "seat.mjs",
    ],
    {
      cwd: root,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
      env: { SystemRoot: process.env.SystemRoot },
    },
  );
  let pending,
    closed = false;
  function stop() {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", stop);
    child.kill();
    pending?.reject(Error("Community run interrupted. No results saved."));
    pending = undefined;
  }
  signal.addEventListener("abort", stop, { once: true });
  child.on("error", stop);
  child.on("exit", stop);
  child.stdin.on("error", stop);
  child.stdout.on("error", stop);
  child.stdout.on("data", (buf) => {
    if (!pending || buf.length !== 1 || buf[0] < 48 || buf[0] > 51)
      return stop();
    const reply = pending;
    pending = undefined;
    reply.resolve(directions[buf[0] - 48]);
  });
  child.stdin.write(JSON.stringify(source) + "\n");
  return {
    close: stop,
    async choose(view) {
      if (closed || pending || signal.aborted)
        throw Error("Community seat unavailable.");
      const timer = setTimeout(stop, 6000);
      try {
        return await new Promise((resolve, reject) => {
          pending = { resolve, reject };
          child.stdin.write(JSON.stringify(view) + "\n");
        });
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
