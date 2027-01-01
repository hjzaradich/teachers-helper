# Hand-over and status

## Where things stand

| Milestone | Plan | Branch | State |
|---|---|---|---|
| 0. An app that installs | `docs/superpowers/plans/2027-01-01-m0-installable-shell.md` | `m0-installable-shell` | Not started |
| 1. Day-one tools | Not written yet | | Waits for Milestone 0 |
| 2. Students, on a practice class | Not written yet | | Waits for Milestone 1 |
| 3. Claude hand-off | Not written yet | | Waits for Milestone 2 |

Last change: 2027-01-01. The repository holds the design, the plans and these notes. No code exists yet.

The task-by-task record of a running milestone is its ledger, `.superpowers/sdd/<plan name>/progress.md`.

## Waiting on the project owner

Nothing yet. When a session needs something from the project owner, it goes here with the date.

## Handed to the teacher

Nothing yet. Each build passed on goes here: date, version, link, and what came back.

## Setting up the Project

1. Give the Project this repository.
2. Paste the block below into the Project's instructions. It is short on purpose: the rules live in `CLAUDE.md`, which sessions working in the repository load on their own.
3. Send the kickoff prompt as the first message.

> This Project builds Teacher's Helper, a Mac app for one high-school biology teacher, from this repository. You manage the build; subagents do the building and the reviewing.
>
> Before anything else, read `CLAUDE.md` and `docs/handoff.md`. They hold the rules, the current status and what to do next. Keep `docs/handoff.md` current, so that a new session can pick the work up from the repository alone.
>
> The repository is public. Never put personal details about the teacher, her school, her students or me in it.
>
> Write to me in plain language. I have no Mac, so I cannot try a build myself. Tell me what was built, what you decided for me, and what you need from me.

## Kickoff prompt

Paste this as the first message to the session that will manage the work:

> Read `CLAUDE.md` and `docs/handoff.md` in this repository, then run Milestone 0.
>
> Execute `docs/superpowers/plans/2027-01-01-m0-installable-shell.md` with the `superpowers:subagent-driven-development` skill on branch `m0-installable-shell`. If a ledger already exists, resume from it. Push after every task and keep going without checking in with me. Stop only for the approvals `CLAUDE.md` says to ask for.
>
> Tell me as soon as the `v0.0.1` pre-release is published, with its link and the install page link, so I can pass them on. When the milestone is done, follow "Finishing a milestone" in `docs/handoff.md`.

## Running a milestone

For the session that manages the subagents.

1. Read `CLAUDE.md`, the spec, the build plan and the milestone's plan.
2. Run `superpowers:subagent-driven-development` on the plan. If its ledger already exists, resume from it. Do not start over.
3. The ledger is versioned in this repository, unlike the skill's default. Commit it on its own before each dispatch and after each task completes, then push the branch:

```bash
git add .superpowers/sdd && git commit -m "Ledger: task 3 complete" && git push
```

4. Keep going without checking in. Stop only for what `CLAUDE.md` lists under "Ask first".
5. Update this file when a milestone starts, when a build is handed over, when something is waiting on the project owner, and when the milestone ends.
6. If GitHub refuses a push the plan calls for (a tag, a `mac-test/*` branch or the milestone branch), do not work around it. Say which push was refused under "Waiting on the project owner" and carry on with the tasks that do not need it.

If the superpowers skills are not available in the session, do the same thing by hand. For each task in order, give a fresh subagent that task's text and the plan's header, and have it write the failing test, implement, run the checks and commit. Then give a second fresh subagent the task text and the diff, and have it check the work against the task and the Global Constraints. Fix what it finds before the next task. Keep the ledger in the same place.

## Finishing a milestone

1. Every task is complete and the whole-branch review is clean, or its findings are ruled on in the ledger. Copy the ledger's rulings and deferred items into this file under a heading for the milestone, because the skill removes its workspace once the review is clean. Commit that removal.
2. Push the branch. Tell the project owner what was built, every ruling made on their behalf, and anything deferred. Ask for the go-ahead to merge and release.
3. On the go-ahead, merge the branch into `main` the way the project owner chooses, tag the release (`v0.1.0` for Milestone 0, `v0.2.0` for Milestone 1, and so on), push `main` and the tag, then watch the run and check the release:

```bash
gh run watch "$(gh run list --branch v0.1.0 --limit 1 --json databaseId --jq '.[0].databaseId')" --exit-status
```

```bash
gh release view v0.1.0 --json assets --jq '.assets[].name'
```

   Expected for Milestone 0: `Teachers-Helper-0.1.0-arm64.dmg` and `Teachers-Helper-0.1.0-x64.dmg`.

4. Give the project owner the release link, `docs/install.md` and the milestone's Mac checklist to pass on. Record it under "Handed to the teacher".
5. When the checklist answers come back, write them into the checklist file. They feed the next plan.

## Starting the next milestone

1. Write its plan with `superpowers:writing-plans`, from the spec, the build plan's task list for that milestone, the code as it now stands, and the teacher's checklist answers. Save it as `docs/superpowers/plans/<date>-m<N>-<name>.md` on a new branch `m<N>-<name>`.
2. Send the project owner the plan's link with a short summary, and wait for their yes.
3. Run it as above.

## Checked before hand-over

These were tried in a cloud session like the one that will do the work, so they need no re-checking:

- The package versions in the Milestone 0 plan install together. TypeScript has to be 6.0.3: typescript-eslint 8.79 refuses TypeScript 7.
- Electron 45 has no install script, so `npm ci` alone does not fetch the Electron program. A `postinstall` script in this project that runs `install-electron` fetches it.
- A throwaway skeleton shaped like Milestone 0, Task 1 built with electron-vite 6 on its default settings (Vite 8, plugin-react 6.4, a sandboxed CommonJS preload) and passed that task's two launch tests, including the second-copy test. It was deleted afterwards; none of it is in the repository.
- Electron 45.8.3 launches under `xvfb-run` and is driven by the preinstalled Playwright 1.63 through `_electron.launch`. As root it needs `--no-sandbox`.
- electron-builder 26.18 with `--dir` and `executableName: teachers-helper` produces `dist/linux-unpacked/teachers-helper`. That packaged app launches under Playwright through `executablePath`, reports `app.isPackaged` as true, and loads sql.js from inside `app.asar` when given `wasmBinary` read from `require.resolve('sql.js/dist/sql-wasm.wasm')`.
- `BrowserWindow.setSize(900, 700)` followed by `getSize()` returns `[900, 700]` under `xvfb-run`.
- `webContents.printToPDF` produces a PDF there, and `globalShortcut.register('Control+Alt+N')` succeeds.
- sql.js 1.17: a 35 MB database with 120,000 notes exports in about 40 ms, encrypts with AES-256-GCM in about 40 ms and reloads in about 40 ms. Foreign keys are off in a new database and in one reopened from bytes, so they must be switched on at every open. They stay on across `export()`.
- sql.js has no FTS5 (FTS4 works). Search uses ordinary queries or MiniSearch.
- `db.run` in sql.js takes one statement when parameters are bound.
- scrypt at N=131072 takes about 300 ms.
- Node's built-in `node:sqlite` exists in Electron 45 but cannot save or load a database as bytes, so it is not used.
- `systemPreferences.promptTouchID` and `safeStorage` are not available on Linux, so neither can be tested here. Both stay out of this build.
- The skill's `task-brief` script extracts every task of the Milestone 0 plan.

Not checked, because it needs a real Mac: whether an ad-hoc-signed app downloaded from GitHub opens after "Open Anyway" in System Settings. Milestone 0, Task 2 exists to find out early. The fallbacks are in section 11 of the spec.

## Questions still open for the teacher

- Her Mac's chip and macOS version. The first Mac checklist asks.
- Whether her Claude for Teachers account has Cowork and file creation turned on. The trial kit in Milestone 1 finds out.
- The school questions behind the "In a week" list in the spec's appendix.
