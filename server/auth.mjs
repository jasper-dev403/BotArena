import { createHash, randomBytes } from "node:crypto";
const hash = (value) => createHash("sha256").update(value).digest("hex");
export function issue(db) {
  const code = randomBytes(20).toString("hex");
  db.prepare("INSERT OR REPLACE INTO admin_login VALUES(1,?,?)").run(
    hash(code),
    Date.now() + 300000,
  );
  return code;
}
export function gate(db) {
  let token = "",
    expires = 0;
  return {
    login(code) {
      if (
        typeof code !== "string" ||
        !db
          .prepare(
            "DELETE FROM admin_login WHERE id=1 AND digest=? AND expires>?",
          )
          .run(hash(code), Date.now()).changes
      )
        return null;
      token = randomBytes(32).toString("hex");
      expires = Date.now() + 3 * 60 * 60 * 1000;
      return token;
    },
    allowed(header) {
      return !!token && expires > Date.now() && header === "Bearer " + token;
    },
    logout() {
      token = "";
    },
  };
}
