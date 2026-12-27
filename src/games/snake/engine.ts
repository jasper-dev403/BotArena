export type Cell = readonly [x: number, y: number];
export type Direction = "up" | "down" | "left" | "right";
// Head first. The neck determines the current heading.
export type Snake = readonly [head: Cell, neck: Cell, ...tail: Cell[]];
export type Pair<T> = readonly [T, T];

export interface State {
  readonly width: number;
  readonly height: number;
  readonly tick: number;
  readonly snakes: Pair<Snake>;
  readonly food: readonly Cell[];
  readonly outcome: "playing" | "player1" | "player2" | "draw";
  readonly reason?:
    | "Head-on"
    | "Double crash"
    | "Wall"
    | "Body"
    | "Turn limit"
    | "Player 1 forfeit"
    | "Player 2 forfeit"
    | "Both forfeited";
}

export const offsets: Record<Direction, Cell> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

function sameCell(a: Cell, b: Cell) {
  return a[0] === b[0] && a[1] === b[1];
}

function planMove(
  snake: Snake,
  direction: Direction,
  food: readonly Cell[],
): Snake {
  const [head, neck] = snake;
  const [x, y] = head;
  const [dx, dy] = offsets[direction];
  const requested: Cell = [x + dx, y + dy];
  // A reversal keeps the snake moving along the neck-to-head vector.
  const next: Cell = sameCell(requested, neck)
    ? [x + (x - neck[0]), y + (y - neck[1])]
    : requested;
  const grows = food.some((cell) => sameCell(cell, next));
  if (grows) return [next, ...snake];
  return [next, head, ...snake.slice(1, -1)];
}

export function byLength(a: Snake, b: Snake): State["outcome"] {
  if (a.length === b.length) return "draw";
  return a.length > b.length ? "player1" : "player2";
}

/** Advance a valid board one simultaneous turn. The match runner replaces food. */
export function step(state: State, moves: Pair<Direction>): State {
  if (state.outcome !== "playing") {
    throw new Error("Cannot advance a finished match");
  }

  const first = planMove(state.snakes[0], moves[0], state.food);
  const second = planMove(state.snakes[1], moves[1], state.food);

  // Both projected bodies block movement, even if one snake crashes.
  // Exclude new heads here because head-on collisions are resolved separately.
  const occupied = [...first.slice(1), ...second.slice(1)];
  function crashes(head: Cell) {
    const [x, y] = head;
    if (x < 0 || x >= state.width || y < 0 || y >= state.height) return "Wall";
    if (occupied.some((cell) => sameCell(cell, head))) return "Body";
  }

  const headOn = sameCell(first[0], second[0]);
  const firstDead = crashes(first[0]);
  const secondDead = crashes(second[0]);
  const both = headOn || (firstDead && secondDead);
  let outcome: State["outcome"] = "playing";
  if (both) outcome = byLength(first, second);
  else if (firstDead) outcome = "player2";
  else if (secondDead) outcome = "player1";

  return {
    ...state,
    tick: state.tick + 1,
    snakes: [first, second],
    food: state.food.filter(
      (cell) => !sameCell(cell, first[0]) && !sameCell(cell, second[0]),
    ),
    outcome,
    reason: headOn
      ? "Head-on"
      : both
        ? "Double crash"
        : (firstDead ?? secondDead),
  };
}
