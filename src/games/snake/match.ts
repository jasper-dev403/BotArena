import {
  byLength,
  step,
  type State,
  type Cell,
  type Pair,
  type Direction,
} from "./engine.ts";
import { controllers, type Controller } from "./controllers.ts";

import { foodCount, turnLimit } from "./protocol.ts";
export { turnLimit };
export const initialLength = 3;

// Mulberry32. Independent streams keep bot tie choices out of food generation.
function generator(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let n = Math.imul(seed ^ (seed >>> 15), seed | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function refill(state: State, random: () => number): State {
  if (state.food.length >= foodCount) return state;
  const { width, height } = state;
  const taken = new Set(
    [...state.snakes.flat(), ...state.food].map(([x, y]) => y * width + x),
  );
  const empty: number[] = [];
  for (let i = 0; i < width * height; i++) if (!taken.has(i)) empty.push(i);
  const food: Cell[] = [...state.food];
  while (food.length < foodCount && empty.length) {
    const i = Math.floor(random() * empty.length);
    const cell = empty[i];
    empty[i] = empty[empty.length - 1];
    empty.pop();
    food.push([cell % width, Math.floor(cell / width)]);
  }
  return { ...state, food };
}

export function simulate(players: Pair<number>, seed: number) {
  return runMatch(
    [controllers[players[0]].choose, controllers[players[1]].choose],
    seed,
  ).frames;
}

export function runMatch(
  bots: Pair<Controller["choose"]>,
  seed: number,
  poll?: (tick: number) => void,
) {
  const failures: (string | null)[] = [null, null];
  const { state: initial, choices, advance } = startBoard(seed);
  let state = initial;
  const frames = [state];
  function decide(side: 0 | 1): Direction {
    const { width, height, snakes, food } = state;
    try {
      return bots[side](
        {
          width,
          height,
          tick: state.tick,
          self: snakes[side],
          opponent: snakes[1 - side],
          food,
        },
        choices[side],
      );
    } catch (error) {
      failures[side] =
        error instanceof Error ? error.message : "Controller failed";
      return "up"; // Discard both moves if either controller failed.
    }
  }
  while (state.outcome === "playing") {
    poll?.(state.tick);
    const moves = [decide(0), decide(1)] as const;
    if (failures[0] || failures[1]) {
      const both = failures[0] && failures[1];
      frames[frames.length - 1] = {
        ...state,
        outcome: both ? "draw" : failures[0] ? "player2" : "player1",
        reason: both
          ? "Both forfeited"
          : failures[0]
            ? "Player 1 forfeit"
            : "Player 2 forfeit",
      };
      break;
    }
    state = advance(state, moves);
    frames.push(state);
  }
  return { frames, failures };
}

export function startBoard(seed: number) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295)
    throw new RangeError("Expected an unsigned 32-bit seed");
  const spawn = generator(seed);
  const choices = [generator(seed ^ 0x12345678), generator(seed ^ 0x98765432)];
  const state = refill(
    {
      width: 27,
      height: 17,
      tick: 0,
      outcome: "playing",
      snakes: [
        [
          [5, 8],
          [4, 8],
          [3, 8],
        ],
        [
          [21, 8],
          [22, 8],
          [23, 8],
        ],
      ],
      food: [],
    },
    spawn,
  );
  function advance(state: State, moves: Pair<Direction>) {
    state = step(state, moves);
    if (state.outcome === "playing") {
      if (state.tick === turnLimit)
        state = {
          ...state,
          outcome: byLength(...state.snakes),
          reason: "Turn limit",
        };
      else state = refill(state, spawn);
    }
    return state;
  }
  return { state, choices, advance };
}

export function humanMatch(seed: number, opponent: Controller["choose"]) {
  const { state: initial, choices, advance } = startBoard(seed);
  let state = initial;
  return {
    initial,
    move(direction: Direction): State {
      if (state.outcome !== "playing") return state;
      const { width, height, tick, snakes, food } = state;
      let reply: Direction;
      try {
        reply = opponent(
          { width, height, tick, self: snakes[1], opponent: snakes[0], food },
          choices[1],
        );
      } catch {
        state = { ...state, outcome: "player1", reason: "Player 2 forfeit" };
        return state;
      }
      state = advance(state, [direction, reply]);
      return state;
    },
  };
}
