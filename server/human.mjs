import { fork } from "node:child_process";

// One local practice seat. Only the worker sees the private program.
// The client submits directions, never custom board positions or source.
export function humanSeat() {
  let seat;
  function close() {
    if (!seat) return;
    clearTimeout(seat.timer);
    seat.child.kill();
    seat = undefined;
  }
  async function move(db, active, { id, seed, session, direction, tick }) {
    if (
      !active.some((e) => e.id === id) ||
      !Number.isInteger(seed) ||
      seed < 0 ||
      seed > 4294967295 ||
      typeof session !== "string" ||
      !/^[a-f0-9]{32}$/.test(session) ||
      !["up", "down", "left", "right"].includes(direction)
    )
      throw Error("Invalid practice move.");
    if (seat?.busy) throw Error("A move is in progress.");
    let source;
    if (tick === 0) {
      close();
      source = db
        .prepare("SELECT source FROM entries WHERE id=? AND game='snake'")
        .get(id).source;
      const child = fork("scripts/human-worker.mjs", [], {
        execArgv: ["--no-node-snapshot", "--experimental-strip-types"],
        env: { SystemRoot: process.env.SystemRoot },
        windowsHide: true,
        stdio: ["ignore", "ignore", "ignore", "ipc"],
      });
      seat = { child, id, seed, session, tick };
    }
    const current = seat;
    if (
      !current ||
      current.session !== session ||
      current.tick !== tick ||
      current.seed !== seed ||
      current.id !== id
    )
      throw Error("Practice expired. Restart the game.");
    current.busy = true;
    clearTimeout(current.timer);
    const child = current.child;
    try {
      const frame = await new Promise((resolve, reject) => {
        function cleanup() {
          child.off("exit", fail);
          child.off("error", fail);
          child.off("message", receive);
        }
        function fail() {
          cleanup();
          reject(Error("Practice interrupted. Restart the game."));
        }
        function receive(frame) {
          cleanup();
          resolve(frame);
        }
        current.timer = setTimeout(fail, 35000);
        child.once("message", receive);
        child.once("error", fail);
        child.once("exit", fail);
        child.send({ source, seed, direction }, (err) => {
          if (err) fail();
        });
      });
      current.tick = frame.tick;
      clearTimeout(current.timer);
      if (frame.outcome !== "playing") close();
      else current.timer = setTimeout(close, 600000).unref();
      return frame;
    } catch (error) {
      close();
      throw error;
    } finally {
      current.busy = false;
    }
  }
  return { close, move };
}
