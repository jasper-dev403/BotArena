import { execFileSync } from "node:child_process";
import { remote, site, verifyOrigins } from "./site.mjs";
verifyOrigins();
execFileSync(
  "git",
  ["-C", "work/pages.git", "push", remote, "refs/heads/main:refs/heads/main"],
  { stdio: "inherit", windowsHide: true },
);
console.log("Pushed the public build. Check GitHub Pages at", site);
