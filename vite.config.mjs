import { controllers } from "./src/games/snake/controllers.ts";
import { install } from "./server/api.mjs";
import { protocol } from "./src/games/snake/protocol.ts";
import { openStore } from "./server/store.mjs";
import { readFileSync, existsSync } from "node:fs";

const hosted = existsSync("work/inbox-origin")
  ? readFileSync("work/inbox-origin", "utf8").trim()
  : "";
if (
  hosted &&
  !/^https:\/\/botarena-inbox\.[a-z0-9-]+\.workers\.dev$/.test(hosted)
)
  throw Error("Check the configured inbox origin.");
// Only the public address and IDs cross the build boundary.
const settings = existsSync("work/practice/public.json")
  ? JSON.parse(readFileSync("work/practice/public.json", "utf8"))
  : null;
if (
  settings &&
  (!/^https:\/\/botarena-practice\.[a-z0-9-]+\.workers\.dev$/.test(
    settings.origin,
  ) ||
    !settings.ids.every(Number.isSafeInteger) ||
    settings.version !== protocol.version)
)
  throw Error("Invalid practice settings. Check the practice deployment.");
const publicGame = settings
  ? { origin: settings.origin, ids: settings.ids }
  : null;
export default {
  define: {
    __PRACTICE__: JSON.stringify(publicGame),
    ...(hosted
      ? { "import.meta.env.VITE_INBOX_URL": JSON.stringify(hosted) }
      : {}),
  },
  server: {
    host: "localhost",
    cors: false,
    watch: { ignored: ["**/work/**"] },
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/.wrangler/**",
        "**/.dev.vars*",
        "**/*.botarena.json",
        "**/hosting/production.json",
        "**/work/**",
        "**/dist-spectator/**",
        "**/*.sqlite*",
      ],
    },
  },
  plugins: [
    {
      name: "local-tournaments",
      configureServer(server) {
        if (
          !existsSync("work/league.sqlite") &&
          existsSync("work/reference.sqlite")
        )
          throw Error("Finish the V8 migration before starting the server.");
        if (hosted && !process.env.INBOX_URL) {
          process.env.INBOX_URL = hosted;
          process.env.INBOX_TOKEN = readFileSync(
            "work/inbox-token",
            "utf8",
          ).trim();
        }
        install(
          server,
          [{ ...protocol, botIds: controllers.map((c) => c.id) }],
          openStore(),
        );
      },
    },
  ],
};
