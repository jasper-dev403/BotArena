import { useMemo, useState } from "react";
import type { BoardData } from "./Pages";
import { modelRecord } from "./results";

export function Compare({ data }: { data: BoardData }) {
  const [opponent, select] = useState(""),
    [seed, choose] = useState("");
  const rows = useMemo(() => {
    const matches = seed
      ? data.matches.filter((m) => String(m.seed) === seed)
      : data.matches;
    const rivals = data.models
      .find((m) => m.name === opponent)
      ?.scripts.map((s) => s.id);
    return data.models
      .flatMap((m) => {
        if (m.name === opponent) return [];
        const record = modelRecord(
          matches,
          m.scripts.map((s) => s.id),
          rivals,
        );
        return record ? [{ name: m.name, ...record }] : [];
      })
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }, [data, opponent, seed]);
  return (
    <details className="compare">
      <summary>Compare models by opponent and seed</summary>
      <div className="strap filters">
        <label>
          Opponent
          <select value={opponent} onChange={(e) => select(e.target.value)}>
            <option value="">Entire field</option>
            {data.models.map((m) => (
              <option key={m.name}>{m.name}</option>
            ))}
          </select>
        </label>
        <label>
          Starting board
          <select value={seed} onChange={(e) => choose(e.target.value)}>
            <option value="">All seeds</option>
            {Array.from({ length: data.seeds }, (_, i) => (
              <option value={i} key={i}>
                Seed {i}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="caption">
        Both seats count. Each row shows how that model performed against{" "}
        {opponent || "the field, including the built-in bots"}. Games within a
        model are excluded. Small samples can give very different rankings.
      </p>
      <div className="sheet">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th>W</th>
              <th>D</th>
              <th>L</th>
              <th>Score</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td>{r.wins}</td>
                <td>{r.draws}</td>
                <td>{r.losses}</td>
                <td>{(100 * r.score).toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>No complete matchups for this selection.</p>}
    </details>
  );
}
