import { communityDraft } from "./community";
import { useState } from "react";

export const spectator = import.meta.env.MODE === "spectator";
export const inboxURL = spectator
  ? (import.meta.env.VITE_INBOX_URL as string | undefined)
  : undefined;
declare const __PRACTICE__: { origin: string; ids: number[] } | null;
export const practiceHost = spectator ? __PRACTICE__ : null;
export function canChallenge(id: string) {
  return (
    !id.startsWith("script-") ||
    !spectator ||
    !!practiceHost?.ids.includes(Number(id.slice(7)))
  );
}
export function challenge(id: string, seed = 10) {
  return link("/?play=" + encodeURIComponent(id) + "&seed=" + seed);
}
export const draftOnly = spectator && !inboxURL;
export function link(path: string) {
  if (!spectator) return path;
  const [route, query] = path.slice(1).split("?");
  return (
    "./?" + (route ? "page=" + route + (query ? "&" : "") : "") + (query ?? "")
  );
}
export type Game = {
  id: string;
  name: string;
  version: string;
  template: string;
  prompt: string;
  bots: string[];
  sources: { id: string }[];
};
type Entry = {
  name: string;
  id: string;
  source?: string;
};
export type Recording<Frame> = {
  run?: number;
  frames: Frame[];
  players: [Entry, Entry];
  seed: number;
  failures: (string | null)[];
};
export type Library = {
  scripts: {
    id: number;
    name: string;
  }[];
  running: boolean;
};
export async function request<T>(
  game: Game,
  path: string,
  data?: unknown,
  token = "",
  onTurn?: (turn: number, total?: number) => void,
  signal?: AbortSignal,
): Promise<T> {
  if (spectator) {
    if (path === "human" && practiceHost && data && typeof data === "object") {
      const res = await fetch(practiceHost.origin + "/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ ...data, version: game.version }),
      });
      if (!res.ok)
        throw Error(
          (await res.json().catch(() => null))?.error ??
            "Practice server unavailable. Try again.",
        );
      return res.json();
    }
    if (path === "overview") return { scripts: [], running: false } as T;
    if (data || !/^(board|matches\/\d+)$/.test(path))
      throw Error("This feature needs the local server.");
    const packed = path.startsWith("matches/");
    const response = await fetch(
      "./data/" + path + (packed ? ".bin" : ".json"),
      packed ? undefined : { cache: "no-cache" },
    );
    if (!response.ok) throw Error("The tournament archive is unavailable.");
    if (packed) {
      if (!response.body || typeof DecompressionStream === "undefined")
        throw Error("Use a browser with gzip support to open this replay.");
      return new Response(
        response.body.pipeThrough(new DecompressionStream("gzip")),
      ).json();
    }
    const board = await response.json();
    if (practiceHost && Array.isArray(board.practiceIds))
      practiceHost.ids =
        board.version === game.version
          ? board.practiceIds.filter(Number.isSafeInteger)
          : [];
    return board;
  }
  const res = await fetch("/api/" + game.id + "/" + path, {
    signal,
    method: data ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(onTurn ? { Accept: "application/x-ndjson" } : {}),
      "X-BotArena": "local",
      "Content-Type": "application/json",
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (
    onTurn &&
    res.body &&
    res.headers.get("content-type")?.includes("application/x-ndjson")
  ) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw Error("Practice stopped before the replay arrived.");
      pending += value;
      if (!value.includes("\n")) continue;
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        const msg = JSON.parse(line);
        if (msg.error) throw Error(msg.error);
        if (msg.record) return msg.record as T;
        if (Number.isInteger(msg.turn)) onTurn(msg.turn, msg.total);
      }
    }
  }
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw new Error(
      "Start the local server with npm run dev to use the tournament library.",
    );
  const value = await res.json();
  if (!res.ok) throw new Error(value.error);
  return value;
}

export function Source({
  name,
  source,
  description,
}: {
  name: string;
  source: string;
  description?: string;
}) {
  return (
    <details className="source">
      <summary>{name}</summary>
      {description && <p>{description}</p>}
      <pre tabIndex={0}>
        <code>{source}</code>
      </pre>
    </details>
  );
}

export function Submission({ game }: { game: Game }) {
  const [status, message] = useState("");
  const [busy, working] = useState(false);
  const [kind, setKind] = useState("unspecified");
  const [code, setCode] = useState("");
  const [fromFile, setFromFile] = useState(false);
  const [custom, setCustom] = useState("");
  const [saved, setSaved] = useState(false);
  async function perform(fn: () => Promise<void>) {
    message("");
    working(true);
    try {
      await fn();
    } catch (e) {
      message(e instanceof Error ? e.message : "Request failed");
    } finally {
      working(false);
    }
  }
  return (
    <main className="page narrow">
      <h1>{draftOnly ? "Build a bot" : "Submit a community bot"}</h1>
      <div className="competition">
        <p className="eyebrow">{game.name}</p>
        <p>
          {draftOnly
            ? "Save your bot as a submission file. Online submissions are closed for now. Keep the file private until you can send it to the organizer."
            : "The organizer reviews each script before it can enter the tournament."}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = Object.fromEntries(new FormData(form));
            perform(async () => {
              const draft = communityDraft(
                {
                  ...data,
                  source: code,
                  format: "botarena-1",
                  game: game.id,
                  version: game.version,
                  standardPrompt: game.prompt,
                  kind,
                  generation: data.generation ?? "",
                  customPrompt: data.customPrompt ?? "",
                  share: data.share === "on",
                },
                game,
              );
              if (draftOnly) {
                const url = URL.createObjectURL(
                  new Blob([JSON.stringify(draft, null, 2)], {
                    type: "application/json",
                  }),
                );
                const a = document.createElement("a");
                a.href = url;
                a.download =
                  (draft.name.replace(/[^a-z0-9_-]/gi, "-") || "bot") +
                  ".botarena.json";
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 30000);
                message("File prepared. Nothing was sent.");
                return;
              }
              if (inboxURL) {
                const base = new URL(inboxURL);
                if (
                  base.origin !== inboxURL ||
                  (base.protocol !== "https:" && base.hostname !== "127.0.0.1")
                )
                  throw Error("Invalid inbox URL.");
                const res = await fetch(base.origin + "/submissions", {
                  method: "POST",
                  credentials: "omit",
                  redirect: "error",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(draft),
                });
                const result = await res.json();
                if (!res.ok) throw Error(result.error || "Submission failed.");
                message("Submitted for review. Receipt " + result.id);
              } else
                await request<{ id: number }>(game, "scripts", {
                  ...draft,
                  fromFile,
                });
              form.reset();
              setFromFile(false);
              setCustom("");
              setCode("");
              setKind("unspecified");
              setSaved(true);
              if (!inboxURL) message("Submitted for review.");
            });
          }}
        >
          <div className="guide">
            <label className="fileButton">
              Open bot draft
              <input
                type="file"
                accept=".json"
                onChange={(e) => {
                  const f = e.target.files?.[0],
                    form = e.target.form;
                  e.target.value = "";
                  if (
                    !f ||
                    !form ||
                    (code && !confirm("Replace the current draft?"))
                  )
                    return;
                  perform(async () => {
                    if (f.size > 200000)
                      throw Error("File exceeds the submission limit.");
                    const draft = communityDraft(
                      JSON.parse(await f.text()),
                      game,
                    );
                    setFromFile(true);
                    setCode(draft.source);
                    setKind(draft.kind);
                    setSaved(false);
                    (
                      form.elements.namedItem("name") as HTMLInputElement
                    ).value = draft.name;
                    (
                      form.elements.namedItem("generation") as HTMLInputElement
                    ).value = draft.generation;
                    (
                      form.elements.namedItem("share") as HTMLInputElement
                    ).checked = draft.share;
                    setCustom(draft.customPrompt);
                    message("Draft loaded. Check sharing before continuing.");
                  });
                }}
              />
            </label>
            <button
              type="button"
              onClick={() =>
                perform(async () => {
                  await navigator.clipboard.writeText(game.prompt);
                  message("Prompt copied.");
                })
              }
            >
              Copy standard prompt
            </button>
            <Source
              name="Standard prompt · Rules and instructions"
              source={game.prompt}
            />
            <p>
              For a standard run, send the prompt as written and use the first
              response. Edits or follow-ups count as a custom prompt.
            </p>
          </div>
          <label>
            Bot name
            <input name="name" placeholder="Bot name" required maxLength={40} />
          </label>
          <details className="origin">
            <summary>How it was written and notes (optional)</summary>
            <label>
              How was the bot written?
              <select
                value={kind}
                name="kind"
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="unspecified">Unspecified</option>
                <option value="manual">My own code</option>
                <option value="standard">Model · Standard prompt</option>
                <option value="custom">Model · Custom prompt</option>
              </select>
            </label>
            {kind === "custom" && (
              <label>
                Your prompt (optional)
                <textarea
                  name="customPrompt"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  maxLength={12000}
                  placeholder="Save the exact prompt with this script"
                />
              </label>
            )}
            <label>
              Notes (optional)
              <input
                name="generation"
                placeholder="Settings or notes"
                maxLength={160}
              />
            </label>
          </details>
          <div className="codeTools">
            <label className="fileButton">
              Load .js file
              <input
                type="file"
                accept=".js,.txt"
                onChange={async (e) => {
                  const f = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (!f) return;
                  if (f.size > 32768) return message("File exceeds 32 KiB.");
                  if (
                    code &&
                    !window.confirm("Replace the current draft with this file?")
                  )
                    return;
                  perform(async () => {
                    setFromFile(true);
                    setCode(await f.text());
                  });
                }}
              />
            </label>
            <span>
              {new TextEncoder().encode(code).length.toLocaleString()} / 32,768
              bytes
            </span>
          </div>
          <label>
            JavaScript · decide(view)
            <textarea
              name="source"
              spellCheck={false}
              value={code}
              required
              onChange={(e) => setCode(e.target.value)}
              placeholder={game.template}
            />
          </label>
          <div className="privacy">
            {!spectator && fromFile && (
              <p>Imported files can enter the community league after review.</p>
            )}
            {inboxURL && (
              <p>
                Approved entries can appear by name in the community league.
                Community games use QuickJS in isolation and have separate
                standings. The inbox removes drafts after 30 days. The organizer
                keeps imported copies separately. Keep a local copy.
              </p>
            )}
            <label className="sharing">
              <input type="checkbox" name="share" /> Allow public sharing of my
              source after approval
            </label>
            <p className="warning">
              Anyone can copy your code, even if you make it private later.
            </p>
            <p>
              Code is private by default. A submission file contains your code,
              prompt and notes. The reviewer can read all three. Leave out
              passwords and API keys.
            </p>
          </div>
          <div className="actions">
            <button
              className="primary"
              disabled={busy || new TextEncoder().encode(code).length > 32768}
            >
              {draftOnly ? "Download bot file" : "Submit for review"}
            </button>
            {!code && (
              <button type="button" onClick={() => setCode(game.template)}>
                Use starter
              </button>
            )}
            {saved && <a href={link("/leaderboard")}>View standings →</a>}
          </div>
          <p role="status">{busy ? "Saving…" : status}</p>
        </form>
      </div>
    </main>
  );
}
