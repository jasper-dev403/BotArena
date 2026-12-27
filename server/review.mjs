import { communityDraft } from "../src/community.ts";
import { saveScript } from "./store.mjs";
export async function review(db, game, data) {
  if (data.action === "importCommunity") {
    const draft = communityDraft(data.draft, game);
    return { id: saveScript(db, game, draft, true) };
  }
  const base = new URL(process.env.INBOX_URL);
  if (
    (base.protocol !== "https:" && base.hostname !== "127.0.0.1") ||
    base.origin !== process.env.INBOX_URL ||
    !(process.env.INBOX_TOKEN?.length >= 32)
  )
    throw Error("Check the private inbox configuration.");
  const remove = data.action === "dismissCommunity";
  if (remove && !/^[a-f0-9-]{36}$/.test(data.id))
    throw Error("Invalid receipt.");
  const result = await fetch(
    base.origin +
      (data.action === "traffic"
        ? "/traffic"
        : "/review" + (remove ? "/" + data.id : "")),
    {
      method: remove ? "DELETE" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + process.env.INBOX_TOKEN },
    },
  );
  if (!result.ok)
    throw Error("Could not open the inbox. Check its URL and access token.");
  return result.json();
}
