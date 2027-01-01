# Hand-over and status

## Where things stand

| Milestone | Plan | Branch | State |
|---|---|---|---|
| 0. An app that installs | `docs/superpowers/plans/2027-01-01-m0-installable-shell.md` | `m0-installable-shell` | In progress since 2027-01-01 |
| 1. Day-one tools | `docs/superpowers/plans/2027-01-01-m1-day-one-tools.md` | `m1-day-one-tools` | In progress since 2027-01-01: shared start done, three tracks run side by side |
| 2. Students, on a practice class | Not written yet | | Waits for Milestone 1 |
| 3. Claude hand-off | Not written yet | | Waits for Milestone 2 |

Last change: 2027-01-01. Milestone 0 is being built, task by task, on its branch. Its ledger says which task is next.

The task-by-task record of a running milestone is its ledger, `.superpowers/sdd/<plan name>/progress.md`.

## Waiting on the project owner

- Optional: the branch `mac-test/v0.0.1` can be deleted now that the release exists.
- 2027-01-01, optional: the branch `mac-test/probe` is left over from a push test before hand-over. It holds nothing of its own and can be deleted from the repository's Branches page. Sessions cannot delete branches.

When a session needs something from the project owner, it goes here with the date.

## Handed to the teacher

Each build passed on goes here: date, version, link, and what came back.

- 2027-01-01, `v0.0.1` (install trial): https://github.com/hjzaradich/teachers-helper/releases/tag/v0.0.1. Installed and opened on the teacher's Mac the same day, showing its window as expected. The signing fallback is not needed.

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
> Execute `docs/superpowers/plans/2027-01-01-m0-installable-shell.md` with the `superpowers:subagent-driven-development` skill on a new branch named `m0-installable-shell`. If a ledger already exists, resume from it. Push after every task and keep going without checking in with me. Stop only for what `CLAUDE.md` says to ask me first.
>
> After Task 2, tell me the install trial is ready for me to publish as pre-release `v0.0.1`, and give me the steps. Keep working while I do it. When the milestone is done, follow "Finishing a milestone" in `docs/handoff.md`.

## Running a milestone

For the session that manages the subagents.

1. Read `CLAUDE.md`, the spec, the build plan and the milestone's plan.
2. Create the branch with the name the plan gives, not one made from the plan's file name:

```bash
git switch -c m0-installable-shell
```

3. Run `superpowers:subagent-driven-development` on the plan. If its ledger already exists, resume from it. Do not start over.
4. The ledger is versioned in this repository, unlike the skill's default. Commit it on its own before each dispatch and after each task completes, then push the branch:

```bash
git add .superpowers/sdd && git commit -m "Ledger: task 3 complete" && git push
```

5. Keep going without checking in. Stop only for what `CLAUDE.md` lists under "Ask first".
6. Update this file when a milestone starts, when a build is handed over, when something is waiting on the project owner, and when the milestone ends.
7. If GitHub refuses a push the plan calls for, do not work around it. Say which push was refused under "Waiting on the project owner" and carry on with the tasks that do not need it.
8. A test in the plan that cannot pass as written is a fault in the plan. Have the implementer report it, correct the plan's text in the same commit as the fix, and note the ruling in the ledger.

If the superpowers skills are not available in the session, do the same thing by hand. For each task in order, give a fresh subagent that task's text and the plan's header, and have it write the failing test, implement, run the checks and commit. Then give a second fresh subagent the task text and the diff, and have it check the work against the task and the Global Constraints. Fix what it finds before the next task. Keep the ledger in the same place.

## Publishing a build

Only the project owner can publish. A session says which version to publish, from which branch, and whether it is a trial.

The project owner, in GitHub:

1. Open the repository's page, choose Releases, then "Draft a new release".
2. Under "Choose a tag", type the version the session gave, such as `v0.0.1`, and choose "Create new tag on publish".
3. Under "Target", pick the branch the session named.
4. Use the version as the title. For a trial build (`v0.0.x`), tick "Set as a pre-release".
5. Choose "Publish release". GitHub then builds the two installer files and adds them to the release. That takes about 15 minutes.
6. Tell the session it is published.

The session then checks that the release holds both installer files:

```bash
gh api 'repos/{owner}/{repo}/releases/tags/v0.0.1' --jq '[.prerelease, (.assets | length)]'
```

Expected: `[true,2]` for a trial and `[false,2]` for a milestone release. If the count is still 0 after 30 minutes, read the run:

```bash
gh api 'repos/{owner}/{repo}/actions/runs?branch=v0.0.1&per_page=1' --jq '.workflow_runs[0] | [.status, .conclusion, .html_url]'
```

Then the session gives the project owner two links to pass on: the release's page, and `docs/install.md` as it stands at that tag. It records the hand-over under "Handed to the teacher".

## Finishing a milestone

1. Every task is complete and the whole-branch review is clean, or its findings are ruled on in the ledger. Copy the ledger's rulings and deferred items into this file under a heading for the milestone, because the skill removes its workspace once the review is clean. Commit that removal.
2. Push the branch. Push it to `mac-test/<name>` too and wait for a green Mac run.
3. Merge the branch into `main` with a merge commit, push `main`, and wait for its run. The project owner approved merging finished work on 2027-01-01, so there is no need to ask:

```bash
scripts/wait-for-ci.sh main
```

4. Tell the project owner what was built, what was decided for them, anything deferred, and what to try in the Windows test copy. Ask them to publish the release from `main`: `v0.1.0` for Milestone 0, `v0.2.0` for Milestone 1, and so on. Check it as above. For Milestone 0 the files are `Teachers-Helper-0.1.0-arm64.dmg` and `Teachers-Helper-0.1.0-x64.dmg`.
5. Give the project owner the release link, the install page and the milestone's Mac checklist to pass on. Record it under "Handed to the teacher".
6. When the checklist answers come back, write them into the checklist file. They feed the next plan.

## Starting the next milestone

1. Write its plan with `superpowers:writing-plans`, from the spec, the build plan's task list for that milestone, the code as it now stands, and the teacher's checklist answers. Save it as `docs/superpowers/plans/<date>-m<N>-<name>.md` on a new branch `m<N>-<name>`.
2. Send the project owner the plan's link with a short summary, and wait for their yes.
3. Run it as above.

## The Claude hand-off trial kit

Milestone 1, task 13. It finds out whether the teacher's Claude account can do the hand-off as designed, before Milestone 3 is built.

- `npm run trial-kit` makes `dist/Teachers-Helper-Claude-trial.zip`, in a cloud session. The project owner passes it on. It needs no release.
- `skill/teachers-helper/` is the skill with its checker. `trial-kit/` is the sample request and the teacher's steps. `src/main/handoff/` has the request and result formats, and a test keeps the sample request and the checker in step with them.
- After a change to the lab shape or the job's instructions, run `npx vitest run src/main/handoff -u` and make the kit again.
- Checked on 2027-01-01 with Claude playing the teacher's session, never in a real teacher account: with the skill and a folder, and in a normal chat with neither the skill nor files. Both gave results the app's format accepts.
- Anthropic's help pages say on that date that Claude for Teachers includes Cowork, and that a teacher account is a Team plan, where code execution is on by default. Cowork runs in the cloud and reaches her folder through the Claude Mac app, so that app has to be open.
- Left for Milestone 3: what the app does when the result file of a batch it has already imported changes, and attaching the skill to each release.

## The Windows test copy

The project owner tries features on a Windows PC by running the app from source. It is for trying things only: the Mac is the one platform that ships, and nothing is built or tested on Windows by GitHub.

- A shortcut there opens the highest-numbered `m<N>-<name>` branch until `main` holds its work, and then `main`. Keep that branch naming.
- What is pushed to the milestone branch is what gets tried, so push only work that starts.
- Windows cannot flush a folder to disk, so `src/main/vault/atomic-write.ts` skips that step there. The shortcut looks for the word `win32` in that file, so leave the comment in place.

## Checked before hand-over

These were tried on 2027-01-01 in a cloud session like the one that will do the work, so they need no re-checking.

Toolchain:

- The package versions in the Milestone 0 plan install together. TypeScript has to be 6.0.3: typescript-eslint 8.79 refuses TypeScript 7.
- Electron 45 has no install script, so `npm ci` alone does not fetch the Electron program. A `postinstall` script in this project that runs `install-electron` fetches it.
- A throwaway skeleton shaped like Milestone 0, Task 1 built with electron-vite 6 on its default settings (Vite 8, plugin-react 6.4, a sandboxed CommonJS preload) and passed that task's two launch tests, including the second-copy test. It was deleted afterwards; none of it is in the repository.
- Electron 45.8.3 launches under `xvfb-run` and is driven by the preinstalled Playwright 1.63 through `_electron.launch`. As root it needs `--no-sandbox`.
- `BrowserWindow.setSize(900, 700)` followed by `getSize()` returns `[900, 700]` under `xvfb-run`.
- `webContents.printToPDF` produces a PDF there, and `globalShortcut.register('Control+Alt+N')` succeeds.
- Without a network block, a page and the main process (`net.fetch`) both reach a server on `127.0.0.1`. With `session.webRequest.onBeforeRequest` cancelling the request, both are refused and the server sees nothing. Task 3's first test rests on this.

Packaging, with electron-builder 26.18:

- `--dir` with `linux.executableName: teachers-helper` produces `dist/linux-unpacked/teachers-helper`. That packaged app launches under Playwright through `executablePath`, reports `app.isPackaged` as true, and loads sql.js from inside `app.asar` when given `wasmBinary` read from `require.resolve('sql.js/dist/sql-wasm.wasm')`.
- `executableName` at the top level of the config renames the Mac app folder to `teachers-helper.app`. Under `linux` it does not.
- The Mac app folders are `dist/mac-arm64/Teacher's Helper.app` and `dist/mac/Teacher's Helper.app`. The program file inside is named `Teacher's`.
- The Mac app declares `LSMinimumSystemVersion` 13.0 on both chip types, so it needs macOS 13 (Ventura) or later. Read from the app folder, which can be built on Linux without signing.

Data:

- sql.js 1.17: a 35 MB database with 120,000 notes exports in about 40 ms, encrypts with AES-256-GCM in about 40 ms and reloads in about 40 ms. Foreign keys are off in a new database and in one reopened from bytes, so they must be switched on at every open. They stay on across `export()`.
- sql.js has no FTS5 (FTS4 works). Search uses ordinary queries or MiniSearch.
- `db.run` in sql.js takes one statement when parameters are bound.
- scrypt at N=131072 takes about 300 ms.
- Node's built-in `node:sqlite` exists in Electron 45 but cannot save or load a database as bytes, so it is not used.
- `systemPreferences.promptTouchID` and `safeStorage` are not available on Linux, so neither can be tested here. Both stay out of this build.

GitHub, from a cloud session on this repository:

- Pushing to `main` and to a `mac-test/*` branch works.
- Pushing a tag and deleting a branch are refused. So is writing through the GitHub API.
- REST reads work for runs, jobs, artifacts, releases, check runs and branches. GraphQL does not, so `gh repo view` and `gh release view` fail.
- `gh api` fills in `{owner}` and `{repo}` from the checkout, including in the lookup `scripts/wait-for-ci.sh` uses.

Settled during Milestone 0, on 2027-01-01:

- An ad-hoc-signed app downloaded from GitHub opens on the teacher's Mac. It has an Apple chip and a macOS version well past the minimum, so she takes the `arm64` file.
- A cloud session may push a workflow file.
- Publishing a release in GitHub runs the `release` job, which attached both installer files to `v0.0.1` in under ten minutes.
- `mac.identity: "-"` gives an ad-hoc signature, and the packaged app starts on GitHub's Apple silicon Mac. The Intel build is made but not started there.
- `scripts/wait-for-ci.sh` works. A push that brings only notes, or no new commit, starts no run, and the script then gives up after five minutes.

The plan:

- The skill's `task-brief` script extracts every task of the Milestone 0 plan.
- A reviewer who had not seen the plan read all 15 tasks against the spec and worked the arithmetic in its tests by hand. It raised 15 points. All are answered in the plan as it now stands: tests that could not pass or passed too early, a settings file written two ways, what happens when a save fails, backups made in the same second, and commands that could watch the wrong run.

## Not checked

- Three of the reviewer's points could not be settled by reading and were answered by making the plan stricter: the menu bar image is now checked in every build, the save timer test waits for the real write, and idle time is fixed at 0 under test until a test sets it.

## Questions still open for the teacher

- Whether her Claude for Teachers account has Cowork and file creation turned on. The trial kit in Milestone 1 finds out.
- The school questions behind the "In a week" list in the spec's appendix.
