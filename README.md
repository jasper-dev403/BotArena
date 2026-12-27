# Run your own BotArena

BotArena compares the programs language models write to play Snake Duel. Give each model the same prompt, collect three JavaScript programs, and let them compete. You can also play against a bot, test a file in your browser or run a separate community league.

This branch includes the site, admin panel, SQLite server, tournament runner, tests and Cloudflare Workers. A new installation starts with four example bots and its own database. The [original leaderboard](https://jasper-dev403.github.io/BotArena/?page=leaderboard) and published replays live on [main](https://github.com/jasper-dev403/BotArena). Private model outputs, submissions and account credentials stay with each organizer.

[Local setup](#local-setup) · [Change the rules](#change-the-rules) · [Tests](#tests) · [Publish a site](#publish-a-site) · [Collect submissions](#collect-submissions) · [Hosted opponents](#hosted-opponents)

## Local setup

The ranked server currently requires **Windows x64, Node.js 22.16.0 x64 and Git**. The runner measures CPU time on Windows and verifies the exact V8 runtime and native module. Use the [Node.js 22.16.0 downloads](https://nodejs.org/dist/v22.16.0/) and [Git for Windows](https://git-scm.com/download/win). The standalone Snake tests work without the Windows runner.

Open PowerShell. If you already checked out this branch, start in the folder containing package.json and skip the first two commands.

```powershell
git clone --branch source --single-branch https://github.com/jasper-dev403/BotArena.git MyArena
cd MyArena
node --version
npm run setup
```

Expect `v22.16.0` and then **Runner verified**. Setup installs the app, community screening tools and pinned native runner. It needs internet access to download dependencies. Cloud accounts are optional.

**Want different rules?** Edit them [before the first launch](#change-the-rules). Then run

```powershell
npm run dev
```

Open the localhost URL printed by Vite. Leave that terminal running. On first launch the server creates `work/league.sqlite` and plays 36 games with the four example bots. Refresh the leaderboard once those finish. Keep this server on localhost. The public site uses a separate static export.

### Sign in and run a tournament

1. In a second PowerShell window, open the same MyArena folder and run `npm run admin`.
2. Add `/admin` to the localhost address from the first window. Paste the single-use code within five minutes. The owner session lasts three hours in that tab.
3. Under **Official**, copy the standard prompt. Ask a model for three independent answers and save the JavaScript in the three slots under one model name. Remove any Markdown fences. Review the code before ranking it.
4. Select the complete draft and choose **Rank selected**. Each new script plays both seats against every opponent. You can pause and resume a run. The last complete standings remain available while it runs.
5. Open **Leaderboard** to compare models and watch replays. Use **Play a bot** to challenge a ranked opponent. **Test my bot** runs a local file without submitting it.

To try the submission flow, use **Submit bot** on localhost, then open **Review** in Admin. Keep third-party files in the import and community review workflow. Only use trusted code you reviewed for official slots or direct local admission. The official runner and hosted practice assume you trust the programs.

## Change the rules

For eight apples, edit the first setting in [protocol.ts](src/games/snake/protocol.ts) before your first game.

```ts
export const foodCount: number = 8;
```

The initial board, replacement food, sample input, prompt and rules identifier all follow that number. The default is five. Run `npm run test:snake` after editing.

| What to change | File |
| --- | --- |
| Movement, collision, growth and simultaneous deaths | [engine.ts](src/games/snake/engine.ts) |
| Board size, spawning, initial snakes and turn order | [match.ts](src/games/snake/match.ts) |
| Rules ID, time limits and the instructions models receive | [protocol.ts](src/games/snake/protocol.ts) |
| Example strategies | [controllers.ts](src/games/snake/controllers.ts) |
| Elo and ranking calculations | [ratings.mjs](server/ratings.mjs) |

For other changes, give the rules a new version, update the prompt and examples, and check the About page. Start a separate checkout and database for each benchmark variant. This keeps old replays, results and prompts together. Generate new entries under the new rules. If you already have results, run `npm run backup` before experimenting. Keep the database and backups private.

## Tests

From the source branch, the Snake suite runs directly with Node 22.16.0. No server, database, npm install or cloud account is needed.

```powershell
npm run test:snake
```

[Engine tests](src/games/snake/engine.test.mjs) and [match scenarios](tests/snake.test.mjs) cover simultaneous movement, reversals, growth, apple replacement, occupied and vacated tails, head swaps, wall and body collisions, forfeits, tiebreaks, seeded replays and the turn limit. Each test names the expected behavior. If you intentionally change a rule, update the matching scenario and add an example that distinguishes the old behavior from the new one.

After local setup, `npm test` runs the full suite, including admin access, isolation, ranking, publication settings and parallel results. Use `npm run build` to check TypeScript and the client build. Use `npm run check-board` to check your saved league.

## Publish a site

The organizer runs tournaments on their PC. GitHub Pages hosts the exported site, leaderboard and replays while the PC is off. Optional Cloudflare services handle online submissions and live challenges. Sign in to your own accounts and review their quotas and billing before deploying.

1. Create a **new empty public repository** on GitHub, for example MySnakeLeague. Leave the README, license and .gitignore options unchecked. Use a separate project repository so site updates stay separate from your source code.
2. Replace YOUR_USERNAME and MySnakeLeague below. Run these from the source folder after the first local tournament finishes.

```powershell
npm run site:configure -- YOUR_USERNAME MySnakeLeague
npm run pages:prepare
npm run preview-spectator
```

3. Inspect the preview and the export's shared-source list. Stop preview with Ctrl+C. Only intentionally shared scripts should appear in that list. Files published to Git can remain in its history.
4. Run `npm run pages:publish`. This builds, verifies and pushes only the public files from the separate Git history in `work/pages.git`. Sign in to GitHub if prompted.
5. In your new repository open **Settings → Pages → Deploy from a branch**. Choose **main** and **/ (root)**, then save. After deployment open `https://YOUR_USERNAME.github.io/MySnakeLeague/`.

Run `npm run pages:publish` again after changing the client or adding a service. The source checkout has no publishing destination until configured. If you rename the repository, rerun the configuration command with `--change` at the end, redeploy both configured Workers, and check Pages settings.

## Collect submissions

Without a hosted inbox, visitors can save a draft to send you separately. To accept online entries, use a Cloudflare account with Workers and D1 available. Check that the names `botarena-inbox` and `botarena-practice` are unused in your account. Complete the Pages configuration above first.

```powershell
npm ci --prefix hosting --ignore-scripts
npm run inbox:test
npm run inbox:setup
```

The test runs locally. Setup asks you to confirm deployment, sign in and select your account. Press Enter to create a database and paste its database_id when prompted. Register a workers.dev subdomain if asked. If setup stops after creating the database, reuse that database ID. If only the final connection check fails, wait for activation and run `npm run inbox:verify`.

Restart the local server, then run `npm run pages:publish`. Submit a sample from your live site. Open **Admin → Review → Check online inbox** on localhost, import the draft and run **Check sample moves**. Use **Rank in community league** for accepted entries. Incoming code stays in the inbox until reviewed. Community games run separately from official model scores. Republish after community changes.

The inbox Worker also supports the admin traffic report. With the inbox configured the public client sends page counts, and the Worker stores daily totals by page, device class and country. Review [the counting logic](hosting/traffic.mjs) and your site's privacy notice before launch.

## Hosted opponents

This optional Worker runs your reviewed official programs directly on Cloudflare. Keep untrusted community code out of it. It has separate bindings from the inbox. Complete the hosting install and login above, rank at least one official model and confirm your Workers plan before proceeding.

```powershell
node --experimental-strip-types scripts/practice-roster.mjs --pin-reviewed
npm run practice:test
npm run practice:deploy -- --confirmed-free
npm run pages:publish
```

Use the first command once, after reviewing all active official scripts. The plan flag is your confirmation and does not check billing. The test compares recorded moves with the Worker emulator. Check a **Play** link from the live leaderboard. The browser receives opponent IDs and moves. Cloudflare receives the approved source privately.

### Automatic updates

After a successful manual publication, enable automatic updates for completed local tournaments with the following PowerShell command.

```powershell
New-Item -ItemType File -Path work/auto-pages
```

If you also deployed hosted practice, enable roster updates with

```powershell
(Get-Content work/practice/public.json -Raw | ConvertFrom-Json).origin | Set-Content work/auto-practice -Encoding ascii
```

With both enabled, ranking a model authorizes running its programs on your Worker. The publisher tests the roster and verifies live access before pushing results. Restart the server. To retry a failed update, run `npm run pages:results`. Disable automatic publishing by removing the local `work/auto-pages` marker. Keep the rest of `work/` intact.

## Keep private files local

Never upload the development directory as a website. Keep `work/`, SQLite files, backups, account tokens, `.env`, `.wrangler/` and `hosting/production.json` private. The source branch includes the server code and database schema. Anyone running a copy controls only their own database and deployments.
