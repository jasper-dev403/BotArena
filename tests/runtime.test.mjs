import assert from "node:assert/strict";
import { readFileSync, existsSync, realpathSync } from "node:fs";
import test from "node:test";
import { runtimePath, runtimeVersion } from "../scripts/runtime.mjs";

test("a checkout uses its private Node and supports per-thread CPU accounting", () => {
  assert.equal(process.versions.node, runtimeVersion);
  assert.equal(realpathSync(process.execPath), realpathSync(runtimePath()));
  const { user, system } = process.threadCpuUsage();
  assert.ok(user >= 0 && system >= 0);
});
test("all supported platforms use the same locked Node release with a matching native binding", () => {
  const { packages } = JSON.parse(
    readFileSync("runtime/package-lock.json", "utf8"),
  );
  for (const [platform, arch, pkg] of [
    ["win32", "x64", "node-win-x64"],
    ["linux", "x64", "node-linux-x64"],
    ["linux", "arm64", "node-linux-arm64"],
    ["darwin", "arm64", "node-bin-darwin-arm64"],
  ]) {
    assert.ok(
      runtimePath(platform, arch)
        .replaceAll("\\", "/")
        .includes("/" + pkg + "/bin/node"),
    );
    const node = packages["node_modules/" + pkg];
    assert.equal(node.version, runtimeVersion);
    assert.equal(node.os, platform);
    assert.equal(node.cpu, arch);
    assert.match(node.integrity, /^sha512-/);
    const suffix = platform === "linux" ? ".glibc" : "";
    assert.ok(
      existsSync(
        "runtime/node_modules/isolated-vm/prebuilds/" +
          platform +
          "-" +
          arch +
          "/isolated-vm.abi" +
          process.versions.modules +
          suffix +
          ".node",
      ),
    );
  }
});
test("unsupported hosts never silently fall back to a different scoring runtime", () => {
  assert.throws(() => runtimePath("darwin", "x64"), /No prebuilt runner/);
  assert.throws(() => runtimePath("linux", "ia32"), /No prebuilt runner/);
});
