import { openStore } from "../server/store.mjs";
import { issue } from "../server/auth.mjs";
const db = openStore();
console.log(
  "Open /admin on your local BotArena server. Single-use code (5 minutes):\n" +
    issue(db),
);
db.close();
