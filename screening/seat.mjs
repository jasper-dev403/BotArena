// One script per process. Neither the other program nor any owner credentials
// enter this process. The host accepts only one direction byte per position.
import { createInterface } from "node:readline";
import { getQuickJS } from "quickjs-emscripten";
import { decision, directions } from "./decision.ts";
const wasm = await getQuickJS();
let source;
for await (const line of createInterface({ input: process.stdin })) {
  if (source === undefined) {
    source = JSON.parse(line);
    continue;
  }
  const move = decision(wasm, source, JSON.parse(line));
  process.stdout.write(move === null ? "!" : String(directions.indexOf(move)));
}
