import type { QuickJSWASMModule } from "quickjs-emscripten-core";

export const directions = ["up", "right", "down", "left"] as const;

// Never install guest callbacks or expose host objects. Only compare primitive
// results to four constants. In particular, do not stringify guest exceptions.
export function decision(
  wasm: QuickJSWASMModule,
  source: string,
  view: unknown,
  practice?: { failure: string },
) {
  const vm = wasm.newContext();
  const start = performance.now();
  try {
    vm.runtime.setMemoryLimit(16 * 1024 * 1024);
    vm.runtime.setMaxStackSize(512 * 1024);
    vm.runtime.setInterruptHandler(() => {
      const over = performance.now() - start >= (practice ? 5000 : 1500);
      if (over && practice) practice.failure = "timeout";
      return over;
    });
    const program = vm.evalCode(
      '"use strict"; delete globalThis.Date; delete Math.random; delete globalThis.WeakRef; delete globalThis.FinalizationRegistry;\n' +
        source,
      "bot.js",
      { type: "global" },
    );
    if (program.error) {
      program.error.dispose();
      return null;
    }
    program.value.dispose();
    if (practice) practice.failure = "runtime";
    const result = vm.evalCode(
      '"use strict";decide(' + JSON.stringify(view) + ")",
      "move.js",
      { type: "global" },
    );
    if (result.error) {
      result.error.dispose();
      return null;
    }
    try {
      if (practice) practice.failure = "invalid";
      for (const dir of directions) {
        const name = vm.newString(dir);
        try {
          if (vm.eq(result.value, name)) return dir;
        } finally {
          name.dispose();
        }
      }
      return null;
    } finally {
      result.value.dispose();
    }
  } finally {
    vm.dispose();
  }
}
