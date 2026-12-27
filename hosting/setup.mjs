import { verify, deploymentOrigin } from "./verify.mjs";
import { verifyOrigins } from "../scripts/site.mjs";
verifyOrigins();
// Owner-run setup only. This command is never part of npm install, dev, or the Pages export.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
const dir = fileURLToPath(new URL(".", import.meta.url));
const work = resolve(dir, "../work"),
  config = resolve(dir, "production.json");
const tokenFile = resolve(work, "inbox-token");
const read = (file) => readFileSync(file, "utf8").trim();

function run(args, input, outputPath) {
  const result = spawnSync(process.execPath, ["cli.mjs", ...args], {
    cwd: dir,
    input,
    stdio: [input ? "pipe" : "inherit", "inherit", "inherit"],
    env: outputPath
      ? { ...process.env, WRANGLER_OUTPUT_FILE_PATH: outputPath }
      : process.env,
  });
  if (result.status !== 0)
    throw Error(
      "Cloudflare command failed. Check the output before continuing.",
    );
}
async function ask(question) {
  const terminal = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return (await terminal.question(question + " ")).trim();
  } finally {
    terminal.close();
  }
}
{
  console.log(
    "This creates a Cloudflare D1 database and deploys the botarena-inbox Worker in your selected account. Stop if that name belongs to a different Worker. Check your plan before proceeding.",
  );
  if ((await ask("Type DEPLOY to continue.")) !== "DEPLOY")
    process.exitCode = 1;
  else {
    mkdirSync(work, { recursive: true });
    if (
      !existsSync(config) ||
      (
        await ask(
          "Reuse the saved database and current Cloudflare login? [Y/n]",
        )
      ).toLowerCase() === "n"
    )
      run(["login"]);
    run(["whoami"]);
    if ((await ask("Type YES if this is the correct account.")) !== "YES")
      throw Error("Account not confirmed.");
    if (!existsSync(config)) {
      const cfg = JSON.parse(read(resolve(dir, "wrangler.json")));
      let id = await ask(
        "Press Enter to create the inbox database, or enter the UUID of your existing BotArena inbox database.",
      );
      if (!id) {
        run(["d1", "create", "botarena-inbox", "--update-config=false"]);
        id = await ask("Paste the database_id printed above without quotes.");
      }
      if (
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
          id,
        ) ||
        /^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(id)
      )
        throw Error("Invalid database ID. Rerun setup with the existing UUID.");
      cfg.d1_databases[0].database_id = id;
      writeFileSync(config, JSON.stringify(cfg, null, 2), { flag: "wx" });
    }
    const flags = ["--config", "production.json"];
    run([
      "d1",
      "execute",
      "DB",
      "--remote",
      "--file=schema.sql",
      "--yes",
      ...flags,
    ]);
    if (!existsSync(tokenFile))
      writeFileSync(tokenFile, randomBytes(32).toString("hex"), {
        flag: "wx",
        mode: 0o600,
      });
    const token = read(tokenFile);
    if (!/^[0-9a-f]{64}$/.test(token)) throw Error("Invalid local token.");
    // Leave the terminal attached so Wrangler can register workers.dev interactively.
    const report = resolve(
      work,
      "deployment-" + randomBytes(12).toString("hex") + ".jsonl",
    );
    run(["deploy", ...flags], undefined, report);
    deploymentOrigin(report);
    run(["secret", "put", "INBOX_TOKEN", ...flags], token + "\n");
    await verify(report);
    console.log(
      "Verified. Restart npm run dev and prepare a new Pages snapshot to enable the form.",
    );
  }
}
