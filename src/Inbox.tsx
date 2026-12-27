import { useEffect, useState } from "react";
import { communityDraft, type Draft } from "./community";
import { Source, request, type Game } from "./Competition";

type Item = { id: string; draft: Draft };
export function Inbox({
  game,
  token,
  online,
  reload,
  busy,
  task,
  refresh,
}: {
  game: Game;
  token: string;
  online: boolean;
  reload: number;
  busy: boolean;
  task: (fn: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const [items, set] = useState<Item[]>([]);
  const [note, say] = useState("");
  const [file, load] = useState<Draft>();

  const [attempt, retry] = useState(0);
  const [checking, check] = useState(online);
  const [error, fail] = useState("");
  useEffect(() => {
    if (!online) return;
    let active = true;
    check(true);
    fail("");
    request<Item[]>(game, "admin", { action: "listCommunity" }, token)
      .then((rows) => {
        if (active) set(rows);
      })
      .catch((err) => {
        if (active) fail(err.message || "Could not reach Cloudflare.");
      })
      .finally(() => {
        if (active) check(false);
      });
    return () => {
      active = false;
    };
  }, [game, online, token, reload, attempt]);
  function remove(id: string) {
    return request(
      game,
      "admin",
      { action: "dismissCommunity", id },
      token,
    ).then(() => {
      set((rows) => rows.filter((r) => r.id !== id));
      retry((n) => n + 1);
    });
  }
  return (
    <div className="inbox">
      <h2>Online inbox</h2>
      <p role="status">
        {!online
          ? "Inbox disconnected. Restart the local server to reload its settings."
          : checking
            ? "Checking Cloudflare…"
            : error
              ? "Inbox unavailable. " + error
              : items.length === 10
                ? "Showing the first 10 submissions."
                : items.length === 0
                  ? "No online submissions waiting."
                  : items.length +
                    " online submission" +
                    (items.length === 1 ? "" : "s") +
                    " waiting."}
      </p>
      <p>
        Import a bot to check its moves or watch it play a baseline. After
        review you can rank it in the community league.
      </p>
      <div className="actions">
        <label className="fileButton">
          Open bot file
          <input
            type="file"
            accept=".json"
            disabled={busy || checking}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              load(undefined);
              say("");
              task(async () => {
                if (f.size > 200000)
                  throw Error("Submission file is too large.");
                load(communityDraft(JSON.parse(await f.text()), game));
              });
            }}
          />
        </label>
        {online && (
          <button
            disabled={busy || checking}
            onClick={() => retry((n) => n + 1)}
          >
            Refresh inbox
          </button>
        )}
      </div>
      <p role="status">{note}</p>
      {[...(file ? [{ id: "", draft: file }] : []), ...items].map(
        ({ id, draft }) => (
          <details key={id} className="incoming">
            <summary>
              {draft.name} ·{" "}
              {draft.share ? "Sharing allowed" : "Private source"}
            </summary>
            <p>
              {draft.kind} · {draft.generation}
            </p>
            {draft.customPrompt && (
              <Source name="Custom prompt" source={draft.customPrompt} />
            )}
            <Source name="JavaScript" source={draft.source} />

            <div className="actions">
              <button
                disabled={busy || checking}
                onClick={() =>
                  task(async () => {
                    const result = await request<{ id: number }>(
                      game,
                      "admin",
                      { action: "importCommunity", draft },
                      token,
                    );
                    say("Added to review as #" + result.id + ".");
                    await refresh();
                    if (id) await remove(id);
                    else load(undefined);
                  })
                }
              >
                Import for review
              </button>
              <button
                disabled={busy || checking}
                onClick={() => {
                  if (!id) load(undefined);
                  else if (
                    confirm("Delete this submission from the online inbox?")
                  )
                    task(() => remove(id));
                }}
              >
                {id ? "Delete from inbox" : "Close file"}
              </button>
            </div>
          </details>
        ),
      )}
    </div>
  );
}
