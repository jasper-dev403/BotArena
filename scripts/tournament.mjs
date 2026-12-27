import { runJob, defaultWorkers, fastMatch } from "./jobs.mjs";
import { publish } from "./league.mjs";
import { openStore } from "../server/store.mjs";
import { snake, database } from "./selected.mjs";
import { tournament, submitted } from "./roundrobin.mjs";

const db = openStore(database);
try {
  const games = [snake];
  const game = games.find((g) => g.id === (process.env.ARENA_GAME ?? "snake"));
  if (!game) throw new Error("Unsupported game");
  if (process.argv[2] === "job") {
    console.log(
      JSON.stringify(
        await runJob(
          db,
          game,
          process.argv[3],
          process.argv[4] === "adaptive"
            ? "adaptive"
            : Number(process.argv[4] ?? defaultWorkers),
        ),
      ),
    );
  } else if (process.argv[2] === "league") {
    try {
      console.log(
        JSON.stringify(publish(db, game, JSON.parse(process.argv[3]))),
      );
    } catch (e) {
      console.log(JSON.stringify({ error: e.message }));
    }
  } else if (process.argv[2] === "practice") {
    const ids = process.argv.slice(4),
      seed = Number(process.argv[3]);

    const players = ids.map(
      (id) =>
        game.builtins.find((b) => b.id === id) ??
        submitted(db, game, Number(id.slice(7))),
    );
    const result = {
      ...(await fastMatch(players, seed, (turn) => {
        if (turn) process.stderr.write("ARENA_TURN " + turn + "\n");
      })),
      players,
      seed,
      version: game.version,
    };

    process.stdout.write(JSON.stringify(result));
  } else {
    const start = performance.now();
    const { rows, ...summary } = tournament(
      db,
      game,
      Number(process.argv[2] ?? 20),
      process.argv.slice(3).map(Number),
      process.env.ARENA_PILOT === "yes",
    );
    console.table(rows);
    console.log({ ...summary, seconds: (performance.now() - start) / 1000 });
  }
} finally {
  db.close();
}
