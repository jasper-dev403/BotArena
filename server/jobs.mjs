import { randomUUID } from "node:crypto";
import { pagesPending } from "./pages.mjs";
import { current, listEntries, jobAdmission } from "./league.mjs";

export function status(db, game) {
  const row = db
    .prepare(
      "SELECT state,done,total,detail,updated,spec FROM jobs WHERE game=?",
    )
    .get(game.id);
  if (!row) return null;
  const { action, adaptive, held, startedAt, width, models } = JSON.parse(
    row.spec,
  );
  return {
    state: row.state,
    publishing: row.state === "complete" && pagesPending(row.detail),
    approvingId: action === "approve" ? JSON.parse(row.spec).id : undefined,
    models,
    draftIds: action === "rankModel" ? JSON.parse(row.spec).ids : undefined,
    startedAt,
    width,
    elapsedMs: startedAt
      ? Math.max(
          0,
          (row.state === "running" ? Date.now() : row.updated) - startedAt,
        )
      : undefined,
    done: row.done,
    total: row.total,
    detail: row.detail,
    updated: row.updated,
    action,
    adaptive,
    held,
  };
}

export function control(db, game, request) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const previous = db.prepare("SELECT * FROM jobs WHERE game=?").get(game.id);
    const token = randomUUID();
    const { action } = request;
    if (action === "hold" || action === "continue") {
      if (previous?.state !== "running") throw Error("No running tournament.");
      const spec = JSON.parse(previous.spec);
      if (!spec.adaptive) throw Error("Holding requires adaptive mode.");
      db.prepare("UPDATE jobs SET spec=? WHERE game=?").run(
        JSON.stringify({ ...spec, held: action === "hold" }),
        game.id,
      );
    } else if (action === "pause" || action === "cancel") {
      if (!["running", "paused", "failed"].includes(previous?.state))
        throw Error("No unfinished job");
      const cancel = action === "cancel";
      if (cancel)
        db.prepare("DELETE FROM checkpoints WHERE game=?").run(game.id);
      db.prepare(
        "UPDATE jobs SET token=?,state=?,updated=?,detail=? WHERE game=?",
      ).run(
        token,
        cancel ? "cancelled" : "paused",
        Date.now(),
        cancel
          ? "Discarded. Rankings unchanged."
          : "Saved through last completed game.",
        game.id,
      );
    } else if (action === "resume") {
      if (!["paused", "failed"].includes(previous?.state))
        throw Error("Pause the run before resuming.");
      if (request.draftIds !== undefined) {
        const spec = JSON.parse(previous.spec),
          league = current(db, game);
        if (
          previous.state !== "paused" ||
          spec.action !== "rankModel" ||
          spec.revision !== request.revision ||
          league.revision !== spec.revision ||
          spec.version !== game.version ||
          spec.expanding
        )
          throw Error("Refresh and resume the current job first.");
        const entries = listEntries(db, game);
        const extra = jobAdmission(entries, game, {
          action: "rankModel",
          draftIds: request.draftIds,
        });
        if (
          extra.replace.length ||
          extra.ids.some((id) => spec.ids.includes(id))
        )
          throw Error("Only new models can join a paused tournament.");
        const combined = [...spec.ids, ...extra.ids];
        const { ids, replace } = jobAdmission(entries, game, {
          action: "rankModel",
          draftIds: combined,
        });
        if (JSON.stringify(replace) !== JSON.stringify(spec.replace))
          throw Error("The roster changed.");
        const names = entries
          .filter(
            (e) =>
              ids.includes(e.id) ||
              (e.status === "active" && !replace.includes(e.id)),
          )
          .map((e) => e.name.toLowerCase());
        if (new Set(names).size !== names.length)
          throw Error("A bot name is already taken.");
        const n = JSON.parse(league.roster).length - replace.length;
        const total = ids.length * (2 * n + ids.length - 1) * league.seeds;
        const models = [
          ...new Set(
            entries.filter((e) => ids.includes(e.id)).map((e) => e.label),
          ),
        ];
        db.prepare("UPDATE jobs SET total=?,spec=? WHERE game=?").run(
          total,
          JSON.stringify({
            ...spec,
            id: undefined,
            draftIds: combined,
            ids,
            models,
            expanding: extra.ids,
          }),
          game.id,
        );
      }
      db.prepare(
        "UPDATE jobs SET state='running',token=?,updated=?,detail='Resuming',spec=json_remove(spec,'$.held','$.adaptive') WHERE game=?",
      ).run(token, Date.now(), game.id);
    } else {
      if (["running", "paused", "failed"].includes(previous?.state))
        throw Error("Resume or discard the unfinished run first.");
      const league = current(db, game);
      if (!league || league.revision !== request.revision)
        throw Error("Refresh the board before starting.");
      const adding = action === "approve" || action === "rankModel";
      const extending = action === "extend";
      if ((adding || extending) && league.version !== game.version)
        throw Error(
          "Rebuild the standings under the new compute rules before approving bots.",
        );
      const entries = listEntries(db, game);
      const roster = JSON.parse(league.roster);
      const { ids, replace } = jobAdmission(entries, game, request);
      const n =
        roster.length -
        replace.length +
        (action === "rebuild" ? ids.length : 0);
      const names = new Set(
        [
          ...entries.filter(
            (e) => e.status === "active" && !replace.includes(e.id),
          ),
          ...roster.filter((b) => !b.id.startsWith("script-")),
        ].map((e) => e.name.toLowerCase()),
      );
      for (const id of ids) {
        const name = entries.find((e) => e.id === id).name.toLowerCase();
        if (names.has(name))
          throw Error(
            "Rename the entry first. A ranked bot has the same name.",
          );
        names.add(name);
      }
      if (
        (action === "rebuild" || extending) &&
        (!Number.isInteger(request.seeds) ||
          request.seeds < 1 ||
          request.seeds > 100)
      )
        throw Error("Use 1–100 seeds.");
      if (extending && request.seeds <= league.seeds)
        throw Error("Choose a higher seed count.");
      if (!["approve", "rankModel", "rebuild", "extend"].includes(action))
        throw Error("Unsupported job");
      const total = adding
        ? ids.length * (2 * n + ids.length - 1) * league.seeds
        : n * (n - 1) * (request.seeds - (extending ? league.seeds : 0));
      db.prepare("DELETE FROM checkpoints WHERE game=?").run(game.id);
      db.prepare(
        "INSERT OR REPLACE INTO jobs VALUES(?,?, 'running',?,0,?,'Starting',?)",
      ).run(
        game.id,
        token,
        JSON.stringify({
          ...request,
          ids,
          replace,
          version: game.version,
          models: [
            ...new Set(
              entries
                .filter((e) => ids.includes(e.id) && e.slot)
                .map((e) => e.label),
            ),
          ],
        }),
        total,
        Date.now(),
      );
    }
    db.exec("COMMIT");
    return token;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function failJob(db, game, token, message) {
  db.prepare(
    "UPDATE jobs SET state='failed',detail=?,updated=? WHERE game=? AND token=? AND state='running'",
  ).run(message, Date.now(), game.id, token);
}
