// Set this before starting a new league. The prompt and rules ID follow it.
export const foodCount: number = 5;
if (!Number.isInteger(foodCount) || foodCount < 1 || foodCount > 27 * 17 - 6)
  throw Error("foodCount must be a whole number from 1 to 453.");
const exampleFood = [
  [2, 3],
  [9, 6],
  [14, 8],
  [16, 4],
  [18, 12],
].slice(0, foodCount);
for (let i = 0; exampleFood.length < foodCount; i++) {
  const x = i % 27,
    y = Math.floor(i / 27);
  if (y === 8 && [3, 4, 5, 21, 22, 23].includes(x)) continue;
  if (!exampleFood.some(([a, b]) => a === x && b === y))
    exampleFood.push([x, y]);
}
export const turnLimit = 2000;
export const decisionMs = 500;
export const decisionTimeout = "Decision timeout";
export const heapMiB = 16;
export const protocol = {
  id: "snake",
  name: "Snake Duel",
  version: foodCount === 5 ? "snake-v8-3" : "snake-v8-3-food-" + foodCount,
  template: `function decide(view) {
  const [x, y] = view.self[0];
  const [nx, ny] = view.self[1];
  if (x !== nx) return x > nx ? "right" : "left";
  return y > ny ? "down" : "up";
}`,
  prompt: `Your objective is to win the BotArena Snake Duel tournament. Design the strongest controller you can. Optimize total tournament points against a diverse field of unknown opponents. You may use any strategy or level of algorithmic complexity that fits the rules and execution budget. A short or simple solution earns no bonus.

DELIVERABLE
Return only runnable plain JavaScript source defining function decide(view). No Markdown, explanations, imports, exports or external dependencies. You may define helper functions. Each turn return exactly one string synchronously: "up", "down", "left" or "right". The platform handles all rendering and scoring. You generate the program once. There are no further model calls.

TOURNAMENT
Every pair plays twice on each seeded starting board, swapping sides. A win earns 1 point, a draw 0.5 and a loss 0. Standings use total points, then fewer forfeits. The aim is to beat opponents, not maximize length by itself. There is no reward for speed of victory or unused compute.

OBSERVATION
You receive a fresh object {width, height, tick, self, opponent, food}. tick counts completed turns, starting at 0. Both snakes are arrays of [x,y] cells, head first and tail last. food is an array of apple coordinates. self always means your snake, whichever seat you occupy. No opponent code, future moves, seed or future apples are visible. Example shape at the start of a game:
{"width":27,"height":17,"tick":0,"self":[[5,8],[4,8],[3,8]],"opponent":[[21,8],[22,8],[23,8]],"food":${JSON.stringify(exampleFood)}}

BOARD AND MOVEMENT
The board is 27 columns by 17 rows. Coordinates are integers. The upper left is [0,0], x ranges from 0 to 26, y from 0 to 16. Right adds 1 to x, left subtracts 1, down adds 1 to y, up subtracts 1. No wrapping, obstacles or diagonal moves. The two length-3 starting bodies are exactly those in the example, in either order. Food positions vary by seed.

1. Both controllers see the same pre-turn board. Both advance one cell simultaneously. No waiting. Requesting a reversal into your neck continues straight instead, along head minus neck.
2. Prepend each new head. If it lands on an apple, grow by one by retaining the old tail. Otherwise remove the old tail. Both grow on a contested apple. No hunger or passive shrinking.
3. A head outside the board or on any retained body cell (including its own) dies. A vacated tail is safe. A growing tail still blocks movement. A crashing snake's projected body still blocks this turn. Shared head destinations and head swaps kill both snakes.
4. One survivor wins regardless of length. If both die, compare lengths after growth. Longer wins, equal lengths draw. If both survive turn ${turnLimit}, use the same length rule. Collisions take precedence even on the final turn.
5. If play continues, untouched apples stay. Replace eaten apples to maintain ${foodCount === 5 ? "five" : foodCount}, sampling uniformly without replacement from empty cells using a seeded generator, or fill all remaining spaces if fewer are available.

EXECUTION
Write a deterministic function of view. No global state across turns, I/O, clock, Math.random, network, files, libraries or asynchronous work. Assume a V8 JavaScript runtime in strict mode with a ${heapMiB} MiB isolate memory setting. Limit source to 32 KiB UTF-8. The time limit per decision is ${decisionMs} ms, including script initialization. Prefer bounded searches and avoid unbounded loops. A timed-out decision is retried once with the same input. A second timeout, an invalid return or a script error forfeits the match. If both fail on the same turn, both receive a forfeit and the match is scored as a draw.`,
} as const;
