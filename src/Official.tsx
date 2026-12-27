import { useState } from "react";
import { request, Source, type Game } from "./Competition";
import type { Entry } from "./Admin";

export function Official({
  game,
  token,
  entries,
  count,
  seeds,
  busy,
  locked,
  task,
  refresh,
  act,
  say,
}: {
  game: Game;
  token: string;
  entries: Entry[];
  count: number;
  seeds: number;
  busy: boolean;
  locked: boolean;
  task: (fn: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  act: (action: string, confirm: string, id: number) => void;
  say: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [code, edit] = useState(["", "", ""]);
  const [share, setShare] = useState(false);
  const [preview, show] = useState<{ id: number; source: string }>();
  const [notice, message] = useState("");
  const label = name.trim();
  const pending = entries.filter((e) => e.status === "pending" && e.slot);
  const labels = Array.from(new Set(pending.map((e) => e.label)));
  const currentModels = [
    ...new Set(
      entries
        .filter((e) => e.official && e.status === "active")
        .map((e) => e.model),
    ),
  ];
  const saved = pending.filter((e) => e.label === label);
  const prior = entries.filter(
    (e) =>
      e.status === "active" &&
      e.official &&
      e.model.toLowerCase() === label.toLowerCase(),
  );
  const games = 3 * (2 * (count - prior.length) + 2) * seeds;
  const bytes = code.map((s) => new TextEncoder().encode(s).length);
  const conflict = saved.some(
    (e) => e.slot !== null && code[e.slot - 1].trim(),
  );
  const outputs = code
    .map((source, i) => ({ source, slot: i + 1 }))
    .filter((o) => o.source.trim() && !saved.some((e) => e.slot === o.slot));
  function changeModel(next: string) {
    if (
      code.some(Boolean) &&
      !window.confirm("Discard unsaved code and switch models?")
    )
      return;
    setName(next);
    setNotes("");
    setShare(false);
    edit(["", "", ""]);
    show(undefined);
    message("");
    say("");
  }
  function update(i: number, source: string) {
    edit((prev) => prev.map((old, j) => (i === j ? source : old)));
    message("");
  }
  return (
    <div className="intake">
      <div className="strap">
        <h2>Official models</h2>
        <button
          className="submit"
          disabled={busy}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(game.prompt);
              message("Standard prompt copied.");
            } catch {
              message("Open the standard prompt below to copy it manually.");
            }
          }}
        >
          Copy standard prompt
        </button>
      </div>
      <p>
        Use three fresh conversations with the same model settings. Save the
        first response from each. You can come back to a saved draft at any
        time.
      </p>
      <Source name="Standard prompt" source={game.prompt} />
      <p>
        Review each script before ranking it. Each decision gets 500 ms of CPU
        time. A second timeout on the same move forfeits that match. The
        tournament continues.
      </p>
      <div role="status">{notice}</div>
      <fieldset disabled={busy}>
        {saved.some((e) => e.kind === "Earlier standard prompt") && (
          <p>
            These saved outputs used a different prompt. Their original prompts
            are preserved.
          </p>
        )}
        <div className="drafts">
          <button onClick={() => changeModel("")}>＋ New model</button>
          {labels.map((l) => (
            <button
              key={l}
              aria-pressed={label === l}
              onClick={() => changeModel(l)}
            >
              {l} · {pending.filter((e) => e.label === l).length}/3
            </button>
          ))}
        </div>
        {currentModels.length > 0 && (
          <details className="replaceModels">
            <summary>Replace a ranked model</summary>
            <div className="drafts">
              {currentModels.map((model) => (
                <button key={model} onClick={() => changeModel(model)}>
                  {model}
                </button>
              ))}
            </div>
          </details>
        )}
        <div className="fields">
          <label>
            Model name
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                message("");
              }}
              maxLength={36}
              placeholder="Model and reasoning level"
            />
          </label>
          <label>
            Run notes (private)
            <input
              maxLength={120}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Settings, date or provider"
            />
          </label>
        </div>
        {conflict && (
          <p className="danger">
            There’s already saved code in one of these slots. Change the model
            name to see your unsaved code.
          </p>
        )}
        {prior.length > 0 && (
          <p className="ruleChange">
            Ranking this set will archive {prior.map((e) => e.name).join(", ")}.
            The current results stay live until every game finishes.
          </p>
        )}
        {[1, 2, 3].map((slot, i) => {
          const fenced =
            /^\s*\x60{3}(?:js|javascript)?\s*\r?\n([\s\S]*?)\r?\n\x60{3}\s*$/i.exec(
              code[i],
            );
          const entry = saved.find((e) => e.slot === slot);
          return (
            <div className="output" key={slot}>
              <div className="strap">
                <b>Output {slot}</b>
                {entry ? (
                  <span>
                    Saved · {entry.shared ? "Shared on approval" : "Private"}
                  </span>
                ) : (
                  <span className={bytes[i] > 32768 ? "danger" : ""}>
                    {bytes[i].toLocaleString()} / 32,768 bytes
                  </span>
                )}
              </div>
              {entry ? (
                <>
                  <p>
                    {entry.name} · {entry.generation}
                  </p>
                  <div className="actions">
                    <button
                      onClick={() =>
                        preview?.id === entry.id
                          ? show(undefined)
                          : task(async () =>
                              show({
                                id: entry.id,
                                ...(await request<{ source: string }>(
                                  game,
                                  "scripts/" + entry.id,
                                  undefined,
                                  token,
                                )),
                              }),
                            )
                      }
                    >
                      {preview?.id === entry.id ? "Hide code" : "Review code"}
                    </button>
                    {!!entry.shared && (
                      <button
                        disabled={locked}
                        onClick={() =>
                          act("hide", "Make this output private?", entry.id)
                        }
                      >
                        Make private
                      </button>
                    )}
                    <button
                      disabled={locked}
                      onClick={() =>
                        act(
                          "reject",
                          "Archive this output and reopen slot " + slot + "?",
                          entry.id,
                        )
                      }
                    >
                      Archive output
                    </button>
                  </div>
                  {preview?.id === entry.id && <pre>{preview.source}</pre>}
                </>
              ) : (
                <>
                  <textarea
                    value={code[i]}
                    aria-label={"Output " + slot}
                    spellCheck={false}
                    placeholder="Paste JavaScript here"
                    onChange={(e) => update(i, e.target.value)}
                  />
                  <input
                    type="file"
                    aria-label={"Load output " + slot}
                    accept=".js,.txt"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      if (file.size > 32768) {
                        message("File exceeds 32 KiB.");
                        return;
                      }
                      if (
                        code[i] &&
                        !window.confirm(
                          "Replace the unsaved code in output " + slot + "?",
                        )
                      )
                        return;
                      try {
                        update(i, await file.text());
                      } catch {
                        message("Could not read that file.");
                      }
                    }}
                  />
                  {fenced && (
                    <button type="button" onClick={() => update(i, fenced[1])}>
                      Remove Markdown fences
                    </button>
                  )}
                  {code[i].trim() &&
                    code
                      .slice(0, i)
                      .some((s) => s.trim() === code[i].trim()) && (
                      <p className="danger">
                        Identical to an earlier output. Check that these came
                        from separate conversations.
                      </p>
                    )}
                </>
              )}
            </div>
          );
        })}
        {saved.length < 3 ? (
          <>
            <label className="opt">
              <input
                type="checkbox"
                checked={share}
                onChange={(e) => setShare(e.target.checked)}
              />{" "}
              Publish the code I’m saving when this set is ranked
            </label>
            {share && <p className="danger">Anyone can copy published code.</p>}
            <button
              className="submit"
              disabled={
                conflict ||
                !label ||
                !outputs.length ||
                bytes.some((n) => n > 32768)
              }
              onClick={() =>
                task(async () => {
                  await request(
                    game,
                    "admin",
                    {
                      action: "saveOfficial",
                      name: label,
                      notes,
                      outputs,
                      share,
                    },
                    token,
                  );
                  setName(label);
                  edit(["", "", ""]);
                  setShare(false);
                  await refresh();
                  message("Draft saved on this server.");
                })
              }
            >
              Save {outputs.length || ""}{" "}
              {outputs.length === 1 ? "output" : "outputs"}
            </button>
          </>
        ) : (
          <>
            <p>
              {games} new games across {seeds} seeds. All three scripts will
              join the standings together.
            </p>
            <button
              className="submit"
              disabled={locked || conflict}
              onClick={() =>
                act(
                  "rankModel",
                  "Rank all three outputs from " +
                    label +
                    " in " +
                    games +
                    " games?" +
                    (prior.length
                      ? " This replaces the current official entries for this model."
                      : ""),
                  saved[0].id,
                )
              }
            >
              Rank all three outputs
            </button>
          </>
        )}
      </fieldset>
    </div>
  );
}
