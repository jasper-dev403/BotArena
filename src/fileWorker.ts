import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";
import load from "@jitl/quickjs-wasmfile-release-sync/emscripten-module";
import { QuickJSFFI } from "@jitl/quickjs-wasmfile-release-sync/ffi";
import { decision } from "../screening/decision";

const sandbox = newQuickJSWASMModuleFromVariant({
  type: "sync",
  importFFI: async () => QuickJSFFI,
  importModuleLoader: async () => load,
});
let source = "";
self.onmessage = async ({ data }) => {
  try {
    if (typeof data.source === "string") source = data.source;
    const practice = { failure: "compile" };
    const dir = decision(await sandbox, source, data.view, practice);
    self.postMessage(dir ?? practice.failure);
  } catch {
    self.postMessage("worker");
  }
};
