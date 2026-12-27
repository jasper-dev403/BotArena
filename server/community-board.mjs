import { controllers } from "../src/games/snake/controllers.ts";
export const seedCount = 3;
export const rules = (game) => game.version + "/community-qjs-0.32.0-1";
export const key = (id) => "entry-" + id;

export function communityBoard(db, game, entries) {
  const members = entries.filter((e) => e.status === "community");
  if (!members.length) return [];
  const byId = new Map(
    members.map((e) => [
      key(e.id),
      { id: e.id, name: e.name, wins: 0, draws: 0, losses: 0, points: 0 },
    ]),
  );
  const known = new Set([...byId.keys(), ...controllers.map((c) => c.id)]);
  const games = db
    .prepare("SELECT rules,seed,a,b,outcome FROM community_games WHERE game=?")
    .all(game.id);
  for (const m of games) {
    if (
      m.rules !== rules(game) ||
      m.a === m.b ||
      !known.has(m.a) ||
      !known.has(m.b) ||
      m.seed < 0 ||
      m.seed >= seedCount ||
      !["player1", "player2", "draw"].includes(m.outcome)
    )
      throw Error("Invalid community schedule. Check the community league.");
    for (const [id, win] of [
      [m.a, "player1"],
      [m.b, "player2"],
    ]) {
      const row = byId.get(id);
      if (!row) continue;
      if (m.outcome === "draw") row.draws++;
      else if (m.outcome === win) row.wins++;
      else row.losses++;
    }
  }
  const rows = [...byId.values()];
  for (const row of rows) {
    if (row.wins + row.draws + row.losses !== 2 * seedCount * (known.size - 1))
      throw Error("Incomplete community schedule.");
    row.points = row.wins + row.draws / 2;
  }
  return rows.sort((a, b) => b.points - a.points || a.id - b.id);
}
