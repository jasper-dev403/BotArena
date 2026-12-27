import { randomUUID } from "node:crypto";

// Lease just the paused job inspected by the owner. A pause from this
// process must never affect a later run started from the admin page.
export function claim(db, game, token) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const next = randomUUID();
    const result = db
      .prepare(
        `UPDATE jobs SET token=?,state='running',updated=?,detail='Overnight run',
    spec=json_remove(spec,'$.held','$.adaptive')
    WHERE game=? AND token=? AND state='paused'
    AND json_extract(spec,'$.version')=?
    AND json_extract(spec,'$.revision')=(SELECT revision FROM league WHERE game=?)
    AND done=(SELECT count(*) FROM checkpoints WHERE game=?)`,
      )
      .run(next, Date.now(), game.id, token, game.version, game.id, game.id);
    if (!result.changes)
      throw Error(
        "No matching paused run. Refresh the admin page and check the saved games.",
      );
    db.exec("COMMIT");
    return next;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function pauseNight(db, game, token, message) {
  return (
    db
      .prepare(
        "UPDATE jobs SET token=?,state='paused',updated=?,detail=? WHERE game=? AND token=? AND state='running'",
      )
      .run(randomUUID(), Date.now(), message, game.id, token).changes === 1
  );
}
