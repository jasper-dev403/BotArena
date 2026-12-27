import { offsets, type Cell, type Direction, type Snake } from "./engine.ts";

export interface Observation {
  readonly tick: number;
  readonly width: number;
  readonly height: number;
  readonly self: Snake;
  readonly opponent: Snake;
  readonly food: readonly Cell[];
}

type Option = { direction: Direction; cell: Cell };
export type Controller = {
  id: string;
  name: string;
  description: string;
  choose: (view: Observation, random: () => number) => Direction;
};

function distance([x, y]: Cell, [a, b]: Cell) {
  return Math.abs(x - a) + Math.abs(y - b);
}

function chooseMove(
  view: Observation,
  random: () => number,
  strategy: "wander" | "greedy" | "bfs" | "flood",
): Direction {
  const { width, height, self, opponent, food } = view;
  const index = ([x, y]: Cell) => y * width + x;
  const blocked = new Uint8Array(width * height);
  // Our tail vacates on a non-food move. The opponent might grow.
  for (const cell of self.slice(0, -1)) blocked[index(cell)] = 1;
  for (const cell of opponent) blocked[index(cell)] = 1;
  const candidates: Option[] = [];
  for (const direction of Object.keys(offsets) as Direction[]) {
    const [dx, dy] = offsets[direction];
    const cell: Cell = [self[0][0] + dx, self[0][1] + dy];
    const [x, y] = cell;
    if (
      x >= 0 &&
      y >= 0 &&
      x < width &&
      y < height &&
      !blocked[index(cell)] &&
      distance(cell, self[1]) !== 0
    )
      candidates.push({ direction, cell });
  }
  if (!candidates.length) {
    // No clear square. Try the opponent's tail if it might vacate.
    const tail = opponent[opponent.length - 1];
    for (const direction of Object.keys(offsets) as Direction[]) {
      const [dx, dy] = offsets[direction];
      if (self[0][0] + dx === tail[0] && self[0][1] + dy === tail[1])
        return direction;
    }
    return "up";
  }
  if (strategy === "wander")
    return candidates[Math.floor(random() * candidates.length)].direction;

  const apples = new Set(food.map(index));
  const size = width * height;
  function score(cell: Cell) {
    if (strategy === "greedy")
      return -Math.min(...food.map((f) => distance(cell, f)), size);
    const occupied = blocked.slice();
    if (apples.has(index(cell))) occupied[index(self[self.length - 1])] = 1;
    const { steps, area } = explore(
      index(cell),
      width,
      occupied,
      apples,
      strategy === "flood",
    );
    if (strategy === "bfs") return -steps;
    // Prefer room to fit the body, avoid contested squares, then seek food.
    const danger =
      distance(cell, opponent[0]) === 1 && opponent.length >= self.length;
    const missing = Math.max(0, self.length + 2 - area);
    return (
      -missing * size * 3 - (danger ? 2 * size : 0) - steps + area / (size + 1)
    );
  }
  const scored = candidates.map(({ direction, cell }) => ({
    direction,
    score: score(cell),
  }));
  const best = Math.max(...scored.map((c) => c.score));
  const tied = scored.filter((c) => c.score === best);
  return tied[Math.floor(random() * tied.length)].direction;
}

// Breadth-first search on the current board. Each cell enters the queue once.
function explore(
  start: number,
  width: number,
  seen: Uint8Array,
  food: Set<number>,
  full: boolean,
) {
  const queue = new Int32Array(seen.length);
  let read = 0,
    write = 0,
    depth = 0,
    steps = seen.length;
  function add(i: number) {
    if (seen[i] === 0) {
      seen[i] = 1;
      queue[write++] = i;
    }
  }
  add(start);
  while (read < write) {
    const end = write;
    while (read < end) {
      const i = queue[read++];
      if (food.has(i) && steps === seen.length) {
        steps = depth;
        if (!full) return { steps, area: write };
      }
      if (i % width !== 0) add(i - 1);
      if (i % width !== width - 1) add(i + 1);
      if (i >= width) add(i - width);
      if (i + width < seen.length) add(i + width);
    }
    depth++;
  }
  return { steps, area: write };
}

export const controllers: readonly Controller[] = [
  {
    id: "flood",
    name: "Flood",
    description:
      "Checks reachable space, avoids dangerous head-ons and seeks food.",
    choose: (v, r) => chooseMove(v, r, "flood"),
  },
  {
    id: "greedy",
    name: "Greedy",
    description: "Minimizes horizontal plus vertical distance to food.",
    choose: (v, r) => chooseMove(v, r, "greedy"),
  },
  {
    id: "bfs",
    name: "BFS",
    description: "Searches around obstacles for a shortest path to food.",
    choose: (v, r) => chooseMove(v, r, "bfs"),
  },
  {
    id: "wander",
    name: "Wander",
    description: "Chooses randomly among immediately clear moves.",
    choose: (v, r) => chooseMove(v, r, "wander"),
  },
];
