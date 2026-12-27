import type { BoardData } from "./Pages";

type Match = BoardData["matches"][number];
export function resultFor(m: Match, id: string) {
  if (id !== m.a && id !== m.b) throw Error("Bot missing from game");
  if (m.outcome === "draw") return "draw";
  return m.outcome === (m.a === id ? "player1" : "player2") ? "win" : "loss";
}

// Limit the field first, then give every generation equal weight.
export function modelRecord(
  matches: Match[],
  ids: string[],
  rivals?: string[],
) {
  const rows = new Map(ids.map((id) => [id, { wins: 0, draws: 0, losses: 0 }]));
  const field = rivals && new Set(rivals);
  for (const m of matches) {
    const a = rows.has(m.a),
      b = rows.has(m.b);
    if (a === b || (field && !field.has(a ? m.b : m.a))) continue;
    const id = a ? m.a : m.b;
    const row = rows.get(id)!;
    switch (resultFor(m, id)) {
      case "win":
        row.wins++;
        break;
      case "draw":
        row.draws++;
        break;
      case "loss":
        row.losses++;
        break;
    }
  }
  let wins = 0,
    draws = 0,
    losses = 0,
    sum = 0;
  for (const row of rows.values()) {
    const n = row.wins + row.draws + row.losses;
    if (!n) return null;
    wins += row.wins;
    draws += row.draws;
    losses += row.losses;
    sum += (row.wins + row.draws / 2) / n;
  }
  return rows.size ? { wins, draws, losses, score: sum / rows.size } : null;
}

export function archiveGames(
  matches: Match[],
  bot: string,
  opponent: string,
  result: string,
  seed: string,
  seat: string,
) {
  return matches.filter((m) => {
    if (seed && String(m.seed) !== seed) return false;
    if (!bot) return true;
    if (m.a !== bot && m.b !== bot) return false;
    if (opponent && (m.a === bot ? m.b : m.a) !== opponent) return false;
    if (seat && (seat === "1" ? m.a : m.b) !== bot) return false;
    return !result || resultFor(m, bot) === result;
  });
}
