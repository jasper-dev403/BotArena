import { protocol, turnLimit } from "./games/snake/protocol";
import source from "./games/snake/controllers.ts?raw";
import { controllers } from "./games/snake/controllers";
import { simulate, initialLength } from "./games/snake/match";
import type { State, Snake as Body } from "./games/snake/engine";

function Snake({ body, side }: { body: Body; side: number }) {
  const [[x, y], [px, py]] = body;
  return (
    <g>
      {body
        .slice(1)
        .reverse()
        .map(([a, b], i) => (
          <g key={i} transform={"translate(" + a * 20 + " " + b * 20 + ")"}>
            <rect
              x=".5"
              y=".5"
              width="19"
              height="19"
              rx="4"
              fill={side ? "#3ddba6" : "#9a78ff"}
              stroke="#1e1b26"
              strokeWidth="1.6"
            />
            <path d="M4 5H15" stroke="white" opacity=".45" strokeWidth="2" />
          </g>
        ))}
      <g
        transform={
          "translate(" +
          (20 * x + 10) +
          " " +
          (20 * y + 10) +
          ") rotate(" +
          (Math.atan2(y - py, x - px) * 180) / Math.PI +
          ")"
        }
      >
        <rect
          x="-11"
          y="-12"
          width="23"
          height="24"
          rx="5"
          fill={side ? "#3ddba6" : "#9a78ff"}
          stroke="#19181f"
          strokeWidth="2"
        />
        {[-5, 5].map((n) => (
          <g key={n}>
            <circle cx="3" cy={n} r="4.6" fill="white" />
            <circle cx="5" cy={n} r="2.7" />
          </g>
        ))}
      </g>
    </g>
  );
}
export function Apple() {
  return (
    <svg viewBox="0 0 16 16" width="18" height="18" aria-label="Apple">
      <path
        d="M8 5V2H6V0H9V3H10V1H15V4H12V5H14V7H15V12H14V14H12V16H4V14H2V12H1V7H2V5H4V4H7V5Z"
        fill="#241e23"
      />
      <path fill="#ff5147" d="M4 6H7V7H9V6H12V8H13V12H11V14H5V12H3V8H4Z" />
      <path fill="white" d="M5 7H7V9H5Z" />
      <path fill="#76c645" d="M10 3H14V2H10Z" />
    </svg>
  );
}
function Board({ state }: { state: State }) {
  return (
    <svg
      viewBox={`0 0 ${20 * state.width} ${20 * state.height}`}
      role="img"
      aria-label={`Snake duel at turn ${state.tick}`}
    >
      <defs>
        <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <rect
            width="20"
            height="20"
            fill="#fcfbee"
            stroke="#dfded1"
            strokeWidth="1"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid)" />
      {state.food.map(([x, y]) => (
        <g
          key={y * state.width + x}
          transform={"translate(" + (20 * x + 1) + " " + (20 * y + 1) + ")"}
        >
          <Apple />
        </g>
      ))}
      <Snake side={0} body={state.snakes[0]} />
      <Snake side={1} body={state.snakes[1]} />
    </svg>
  );
}
export const games = [
  {
    ...protocol,
    about: `Both snakes move at once. The survivor wins. If both crash or last ${turnLimit} turns, length decides the result. Equal lengths draw.`,
    describeEnd: (state: State) => {
      const reason = state.reason ?? "";
      return ["Head-on", "Double crash", "Turn limit"].includes(reason)
        ? reason + " by length"
        : reason;
    },
    sources: controllers.map((c) => ({ id: c.id, source })),
    Board,
    simulate,
    bots: controllers.map((c) => c.name),
    descriptions: controllers.map((c) => c.description),
    stats: (state: State, side: number) => [
      { label: "Length", value: state.snakes[side].length },
      {
        label: "Apples",

        value: state.snakes[side].length - initialLength,
      },
    ],
  },
];
