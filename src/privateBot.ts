import { fastFile } from "./fastFile";
import type { Direction, State } from "./games/snake/engine";
import { communityDraft } from "./community";
import { protocol } from "./games/snake/protocol";

export async function readPracticeFile(file: File) {
  if (file.size > 100000)
    throw Error("Choose a smaller file. JavaScript is limited to 32 KiB.");
  const text = await file.text();
  if (/\.json$/i.test(file.name)) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw Error("Choose a BotArena JSON file or plain JavaScript.");
    }
    return communityDraft(data, protocol).source;
  }
  if (
    !text.trim() ||
    text.includes("\0") ||
    new TextEncoder().encode(text).length > 32768
  )
    throw Error("Choose plain JavaScript up to 32 KiB.");
  return text;
}

export function filePlayer(source: string, fast = false) {
  const worker = fast
    ? fastFile()
    : new Worker(new URL("./fileWorker.ts", import.meta.url), {
        type: "module",
      });
  let first = true,
    cancel: (() => void) | undefined;
  return {
    choose({ width, height, tick, snakes, food }: State) {
      return new Promise<Direction>((resolve, reject) => {
        const stop = (code = "worker") => {
          clearTimeout(timer);
          cancel = undefined;
          worker.terminate();
          const errors: Record<string, string> = {
            timeout: fast
              ? "Your script exceeded the practice time limit."
              : "QuickJS ran out of time after 5 seconds. For your own trusted code, try fast mode.",
            compile:
              "Couldn’t load the program. Use plain JavaScript without Markdown or imports.",
            runtime:
              "The script failed while calling decide(view). Check the function and memory use.",
            invalid:
              "decide(view) must return exactly up, down, left or right.",
            worker:
              "The browser could not run this worker. Refresh the page or try another browser.",
          };
          reject(
            Error(
              "Turn " + (tick + 1) + " · " + (errors[code] ?? errors.worker),
            ),
          );
        };
        const timer = setTimeout(
          () => stop(firstMove && !fast ? "worker" : "timeout"),
          first ? (fast ? 5000 : 15000) : fast ? 3000 : 6500,
        );
        const firstMove = first;
        cancel = stop;
        worker.onerror = () => stop();
        worker.onmessage = ({ data }: MessageEvent) => {
          if (!["left", "right", "up", "down"].includes(data))
            return stop(data);
          clearTimeout(timer);
          cancel = undefined;
          resolve(data);
        };
        worker.postMessage({
          source: first ? source : undefined,
          view: {
            width,
            height,
            tick,
            self: snakes[0],
            opponent: snakes[1],
            food,
          },
        });
        first = false;
      });
    },
    close() {
      cancel?.();
      worker.terminate();
    },
  };
}
