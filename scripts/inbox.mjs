import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { inbox } from "../server/inbox.mjs";
mkdirSync("work", { recursive: true });
const db = new DatabaseSync("work/inbox.sqlite");
const server = inbox(db, process.env.INBOX_ORIGIN, process.env.INBOX_TOKEN);
server.listen(8787, "127.0.0.1", () =>
  console.log("Standalone inbox listening on loopback port 8787"),
);
