// Throwaway process. Only the candidate and public positions arrive on stdin.
import { getQuickJS } from "quickjs-emscripten";
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { source, views, trial } = JSON.parse(Buffer.concat(chunks).toString());
const wasm = await getQuickJS();
const legal = ["up", "right", "down", "left"];
function sample(view) {
  const vm = wasm.newContext();
  try {
    vm.runtime.setMemoryLimit(16 * 1024 * 1024);
    vm.runtime.setMaxStackSize(512 * 1024);
    const start = performance.now();
    vm.runtime.setInterruptHandler(() => performance.now() - start >= 1500);
    const result = vm.evalCode(
      '"use strict"; delete globalThis.Date; delete Math.random;\n' +
        source +
        "\n;decide(" +
        JSON.stringify(view) +
        ")",
      "candidate.js",
      { type: "global" },
    );
    if (result.error) {
      result.error.dispose();
      return performance.now() - start >= 1500 ? "interrupted" : "error";
    }
    try {
      for (const move of legal) {
        const str = vm.newString(move);
        try {
          if (vm.eq(result.value, str)) return move;
        } finally {
          str.dispose();
        }
      }
      return "invalid";
    } finally {
      result.value.dispose();
    }
  } finally {
    vm.dispose();
  }
}
if (trial) {
  const { runMatch } = await import("../src/games/snake/match.ts");
  const { controllers } = await import("../src/games/snake/controllers.ts");
  const opponent = controllers.find((c) => c.id === trial.opponent);
  const runs = [];
  for (const side of [0, 1]) {
    let moves = "",
      issue = null;
    const pick = (view) => {
      const direction = sample(view);
      if (!legal.includes(direction)) {
        issue = direction;
        throw Error("Screening ended");
      }
      moves += legal.indexOf(direction);
      return direction;
    };
    runMatch(
      side === 0 ? [pick, opponent.choose] : [opponent.choose, pick],
      trial.seed,
    );
    runs.push({ moves, issue });
  }
  process.stdout.write(JSON.stringify({ runs }));
} else {
  let passed = 0,
    issue = null;
  for (const view of views) {
    const first = sample(view);
    if (!legal.includes(first)) {
      issue = first;
      break;
    }
    if (first !== sample(view)) {
      issue = "inconsistent";
      break;
    }
    passed++;
  }
  process.stdout.write(JSON.stringify({ passed, issue }));
}
