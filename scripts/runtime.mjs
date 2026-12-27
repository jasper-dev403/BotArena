import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const manifest = JSON.parse(
  readFileSync(new URL("../runtime/package.json", import.meta.url), "utf8"),
);
export const runtimeVersion = manifest.optionalDependencies["node-win-x64"];

export function runtimePath(platform = process.platform, arch = process.arch) {
  const pkg = {
    "win32-x64": "node-win-x64",
    "linux-x64": "node-linux-x64",
    "linux-arm64": "node-linux-arm64",
    "darwin-arm64": "node-bin-darwin-arm64",
  }[platform + "-" + arch];
  if (!pkg)
    throw Error(
      "No prebuilt runner for " +
        platform +
        " " +
        arch +
        ". Use Windows x64, Linux x64/arm64 with glibc or macOS on Apple silicon.",
    );
  if (manifest.optionalDependencies[pkg] !== runtimeVersion)
    throw Error("Runner version mismatch.");
  return fileURLToPath(
    new URL(
      "../runtime/node_modules/" +
        pkg +
        "/bin/" +
        (platform === "win32" ? "node.exe" : "node"),
      import.meta.url,
    ),
  );
}
