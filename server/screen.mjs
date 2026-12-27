import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { controllers } from "../src/games/snake/controllers.ts";
import { simulate, runMatch, turnLimit } from "../src/games/snake/match.ts";
import { quarantined } from "./league.mjs";
const root = fileURLToPath(new URL("../screening/", import.meta.url));
let busy = false;
function samples() {
  const views = [];
  for (const [a, b, seed] of [
    [0, 1, 0],
    [2, 3, 1],
    [3, 2, 2],
  ]) {
    const frames = simulate([a, b], seed);
    for (const frame of [
      frames[0],
      frames[Math.floor((frames.length - 1) / 2)],
    ]) {
      const { width, height, tick, food, snakes } = frame;
      for (const i of [0, 1])
        views.push({
          width,
          height,
          tick,
          food,
          self: snakes[i],
          opponent: snakes[1 - i],
        });
    }
  }
  return views;
}
export async function screen(db, game, id, trial) {
  const opponent = controllers.find((c) => c.id === trial?.opponent);
  if (
    trial !== undefined &&
    (!opponent ||
      !Number.isInteger(trial.seed) ||
      trial.seed < 0 ||
      trial.seed > 4294967295)
  )
    throw Error("Choose a baseline and valid seed.");
  if (
    db
      .prepare("SELECT 1 FROM jobs WHERE game=? AND state='running'")
      .get(game.id)
  )
    throw Error("Wait for ranked games to finish before screening.");
  if (busy) throw Error("A screening check is already running.");
  if (game.id !== "snake" || !Number.isSafeInteger(id) || !quarantined(db, id))
    throw Error("Select an imported Snake script.");
  const { source } = db
    .prepare("SELECT source FROM entries WHERE game=? AND id=?")
    .get(game.id, id);
  const views = trial ? [] : samples();
  busy = true;
  try {
    const result = await new Promise((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [
          "--permission",
          "--experimental-strip-types",
          ...(trial
            ? ["--allow-fs-read=" + join(root, "../src/games/snake/")]
            : []),
          "--allow-fs-read=" + root,
          "--max-old-space-size=64",
          join(root, "runner.mjs"),
        ],
        {
          cwd: root,
          windowsHide: true,
          timeout: trial ? 90000 : 20000,
          maxBuffer: 8192,
          env: { SystemRoot: process.env.SystemRoot },
        },
        (error, stdout) => {
          if (error)
            return reject(
              Error(
                "Screening stopped. Check the runner installation or resource limits.",
              ),
            );
          try {
            resolve(JSON.parse(stdout));
          } catch {
            reject(Error("Unexpected screening response."));
          }
        },
      );
      child.stdin.on("error", () => {});
      child.stdin.end(
        JSON.stringify({
          source,
          views,
          trial: trial
            ? { seed: trial.seed, opponent: opponent.id }
            : undefined,
        }),
      );
    });
    if (trial) {
      if (!Array.isArray(result.runs) || result.runs.length !== 2)
        throw Error("Incomplete test.");
      return {
        seed: trial.seed,
        opponent: opponent.name,
        runs: result.runs.map(({ moves, issue }, side) => {
          if (
            typeof moves !== "string" ||
            moves.length > turnLimit ||
            !/^[0123]*$/.test(moves) ||
            ![null, "error", "invalid", "interrupted"].includes(issue)
          )
            throw Error("Invalid test output.");
          const pick = ({ tick }) => {
            if (tick >= moves.length) throw Error("Test ended");
            return ["up", "right", "down", "left"][Number(moves[tick])];
          };
          const { frames, failures } = runMatch(
            side === 0 ? [pick, opponent.choose] : [opponent.choose, pick],
            trial.seed,
          );
          if (
            !!failures[side] !== !!issue ||
            frames.at(-1).tick !== moves.length ||
            failures[1 - side]
          )
            throw Error("Test replay mismatch.");
          return { moves, issue };
        }),
      };
    }
    if (
      !Number.isInteger(result.passed) ||
      result.passed < 0 ||
      result.passed > views.length ||
      ![null, "error", "interrupted", "invalid", "inconsistent"].includes(
        result.issue,
      )
    )
      throw Error("Invalid screening response.");
    return { passed: result.passed, total: views.length, issue: result.issue };
  } finally {
    busy = false;
  }
}
