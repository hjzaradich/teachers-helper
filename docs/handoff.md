# Hand-over and status

## Where things stand

| Milestone | Plan | Branch | State |
|---|---|---|---|
| 0. An app that installs | `docs/superpowers/plans/2027-01-01-m0-installable-shell.md` | `m0-installable-shell` | Finished 2027-01-01, on `main`. Not published on its own: see "Handed to the teacher" |
| 1. Day-one tools | `docs/superpowers/plans/2027-01-01-m1-day-one-tools.md` | `m1-day-one-tools` | Finished 2027-01-01, on `main`. Published as `v0.2.0` on 2027-01-02 |
| 2. Students, on a practice class | `docs/superpowers/plans/2027-01-01-m2-students.md` | `m2-students` | Finished 2027-01-02, on `main` as version 0.3.0. Not published by itself: it goes out with 0.4.0 |
| 3. Claude hand-off | `docs/superpowers/plans/2027-01-01-m3-claude-handoff.md` | `m3-claude-handoff` | Built and reviewed 2027-01-02 as version 0.4.0. Left: a green Mac run, a try in the Windows test copy, the merge to `main` |

Last change: 2027-01-02. Milestone 3 is built. What was decided and put off is in `docs/m1-decisions.md`, `docs/m2-decisions.md` and `docs/m3-decisions.md`, and under "Milestone 0: decisions and deferred items" at the end of this file for Milestone 0.

The task-by-task record of a running milestone is its ledger, `.superpowers/sdd/<plan name>/progress.md`.

## Waiting on the project owner

- 2027-01-02: try version 0.4.0 in the Windows test copy, which opens `m3-claude-handoff`. Then, once it is on `main`, publish `v0.4.0` from `main`. The steps are under "Publishing a build".
- Optional: the branch `mac-test/v0.0.1` can be deleted now that the release exists.
- 2027-01-01, optional: the branch `mac-test/probe` is left over from a push test before hand-over. It holds nothing of its own and can be deleted from the repository's Branches page. Sessions cannot delete branches.

When a session needs something from the project owner, it goes here with the date.

## Handed to the teacher

Each build passed on goes here: date, version, link, and what came back.

- 2027-01-01, `v0.0.1` (install trial): https://github.com/hjzaradich/teachers-helper/releases/tag/v0.0.1. Installed and opened on the teacher's Mac the same day, showing its window as expected. The signing fallback is not needed.
- `v0.1.0` was not published. The project owner chose on 2027-01-01 to skip it, because Milestone 0 alone gives the teacher little to use. Her next version after the trial is `v0.2.0`, the first with the day-one tools. The Mac checklist for Milestone 0 was folded into `docs/mac-checklist-m1.md`.
- 2027-01-02, `v0.2.0` (day-one tools): https://github.com/hjzaradich/teachers-helper/releases/tag/v0.2.0. Both installers are there. The links to the `arm64` installer, `docs/install.md` and `docs/mac-checklist-m1.md` went to the project owner to pass on. Her checklist answers are awaited.
- `v0.3.0` was not published. The project owner chose on 2027-01-02 to go straight to `v0.4.0`, which contains it. Its Mac checks were folded into `docs/mac-checklist-m3.md`.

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
5. Choose "Publish release". GitHub then builds three files and adds them to the release: the two installers and `claude-skill.zip`, the Claude skill. That takes about 15 minutes.
6. Tell the session it is published.

The session then checks that the release holds all three files:

```bash
gh api 'repos/{owner}/{repo}/releases/tags/v0.0.1' --jq '[.prerelease, (.assets | length)]'
```

Expected: `[true,3]` for a trial and `[false,3]` for a milestone release. A build from a branch that does not have `scripts/build-skill.js` yet holds the two installers only. If the count is still below the expected number after 30 minutes, read the run:

```bash
gh api 'repos/{owner}/{repo}/actions/runs?branch=v0.0.1&per_page=1' --jq '.workflow_runs[0] | [.status, .conclusion, .html_url]'
```

Then the session gives the project owner two links to pass on: the release's page, and `docs/install.md` as it stands at that tag. It records the hand-over under "Handed to the teacher".

## Finishing a milestone

1. Every task is complete and the whole-branch review is clean, or its findings are ruled on in the ledger. Copy the ledger's rulings and deferred items into this file under a heading for the milestone, because the skill removes its workspace once the review is clean. A long list gets a file of its own, like `docs/m1-decisions.md`. Commit that removal.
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
- The teacher tried it on 2027-01-01 on her own Mac: she could add the skill, the shared folder worked, and the result file came back in about 10 minutes. It passes the checker and the app's own schema. It does not need a teacher account. So the folder is the main route, and a normal chat the second. The result file itself is not in the repository.
- Left for Milestone 3: what the app does when the result file of a batch it has already imported changes.
- `npm run skill` makes `dist/teachers-helper-skill.zip`, the zip to give to Claude, and `dist/claude-skill.zip`, which holds only that one. The release job attaches `claude-skill.zip`, so that Safari, which opens downloaded zips, leaves the inner one whole. The trial kit holds the inner one.

## The other Claude drafts

Prepared ahead of Milestone 3 on 2027-01-01: the request, the result format, the instructions and the checks of the four job types besides the lab. They work the same with a shared folder and in a normal chat. Nothing in the app uses them yet.

| Job type | Builds the request | Shape of the draft (`src/shared/draft-formats.ts`) |
|---|---|---|
| `rubric-draft` | `rubric-draft.ts` | `rubricDraftSchema` |
| `lesson-outline` | `lesson-outline.ts` | `lessonOutlineSchema` |
| `slide-deck` | `slide-deck.ts` | `slideDeckSchema` |
| `question-set` (hooks and check-ins) | `question-set.ts` | `questionSetSchema` |

- All are in `src/main/handoff/`. `JOB_TYPES` in `job-types.ts` lists them with the lab. For an import, call `JOB_TYPES[type].read(job, output)`, with the job as the app kept it. It throws if the output does not fit. Otherwise it gives the draft and `lookAt`, sentences to show the teacher next to it, such as "Day 2 adds up to 55 minutes, and your class is 50."
- The formats need nothing new from the skill, so the one the teacher has works for them. The skill's own text got two small wording changes, which reach her with the next version of it.
- A number the teacher asks for, such as days or slides, is set in the request's schema. Claude then fixes a wrong number itself, while the app only mentions it.
- `samples/<type>/` holds a made-up request and Claude's answer to it. The slides were made from the sample outline. Milestone 3 can build its drafts inbox and its PowerPoint files against them. After a change to a shape or to instructions, run `npx vitest run src/main/handoff -u`. If the shape changed, try the sample with Claude again.
- Tried on 2027-01-01 with Claude playing the teacher's session, never in a real teacher account: the outline and the questions with the skill and a folder, the slides in a normal chat, the rubric both ways. One rubric came from a Word file with points that did not add up and a line telling AI tools to give full points. Claude kept the points, said so, and ignored the line. Some instructions were made clearer after these tries, so the sample answers for the questions and the slides come from slightly earlier wording.

Choices made:

- A rubric criterion carries `basis`, the words of the directions it rests on, so the teacher sees what Claude added. It is for the review, not for the saved rubric. Otherwise the shape is that of the starter rubrics. Sort levels by points on import: the format cannot hold Claude to an order.
- Points in the directions win over the total the teacher typed, because students have seen them.
- Outlines and slides never hold steps for a wet lab. They name it, and the lab kit with its safety check does the rest.
- The outline, slides and questions never ask students about their own or their family's health, body, traits, ancestry or beliefs.
- Answers to questions on slides have their own field, so the app can keep them in the speaker notes.

Left for Milestone 3: the forms, sending a file as an attachment or as text, whether the lab job should also keep away from questions about students' own health and family (its instructions only rule out body fluids, and changing them changes the trial request), and the test of every job type against the practice class. Until then a test makes sure that the code that builds requests imports nothing but the formats.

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

- An ad-hoc-signed app downloaded from GitHub opens on the teacher's Mac. She takes the `arm64` file.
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

- The school questions behind the "In a week" list in the spec's appendix.

## Milestone 0: decisions and deferred items

Copied from the milestone's ledger when it ended on 2027-01-01. The ledger itself is in the git history of `.superpowers/sdd/`. Checks at the end: 273 unit tests, 81 end-to-end tests, 2 on the packaged app, and a run on GitHub's Mac.

Two items were done first in Milestone 1: the split of `src/main/index.ts`, and a way to make a new recovery code.

### Rulings

Each says what was decided, why, and what it costs if wrong.

- R1 Ruling: until Task 10 adds `platform.ts`, no code reads `process.platform`; nothing in Tasks 1-9 needs it — the constraint binds every task — costs nothing if wrong.
- R2 Ruling: the fixture helpers never depend on `__thTest` or on Print — the packaged app has neither — costs a fixture edit if wrong.
- R3 Ruling: the managing session also pushes `mac-test/m0` partway, after Tasks 8, 10 and 12 — a Mac-only failure found at Task 15 would be expensive — costs some free build time.
- R4 Ruling: `flush({ snapshot: true })` with nothing unsaved writes no data file but still takes a forced snapshot, from the encrypted data file already on disk — spec section 7 says at every lock and quit — costs a near-duplicate snapshot if wrong.
- R5 Ruling: once the data file is written the save has succeeded. A failed snapshot or prune is logged and does not reject, retry or call `onError` — the banner would otherwise be false — costs a less visible snapshot failure if wrong.
- R6 Ruling: `create` writes the keys file first; if the data file then cannot be written, it removes the keys file it just made, so trying again works. First run shows any setup failure in plain words — otherwise one failed Finish blocks setup for good — costs a small edit if wrong.
- R7 Ruling: `unlockWithRecovery` also saves the new passcode when the data file is `corrupt`, but changes nothing on disk for `newer-version` — restoring a snapshot then works with the passcode just chosen — costs a small edit if wrong.
- R8 Ruling: overlapping `Vault.lock()` calls share one lock, and locking a locked vault does nothing. Callers handle a rejection; the save banner reports it — costs nothing if wrong.
- R9 Ruling: Task 14 adds the channel `app:version` — smallest way to show the version — costs nothing if wrong.
- R10 Ruling: a successful `Backups.run` prunes. On quit the order is lock, then back up if something changed, then exit; a failed backup never stops the quit — the spec sets the retention but no trigger — costs a one-line move if wrong.
- R11 Ruling: `exportAll` reads everything from the database before its first `await` — costs nothing if wrong.
- R12 Ruling: TypeScript `strict`, without `noUncheckedIndexedAccess`; `no-explicit-any` is off for `e2e/` only — the plan's tests are written that way — costs a config edit if wrong.
- R13 Ruling: both `dist:dir` and `dist:mac` pass `--publish never` — only the release job attaches files — costs nothing if wrong.
- R14 Ruling: `delayMs` defaults to 200, not 300 — spec section 7 says written within 300 ms, and a large file takes about 80 ms to save; every listed test still holds — costs a few more writes if wrong.
- R15 Ruling: where a listed test reads `__thTest` straight after a click, `expect.poll` may replace the single read — same assertion, no race — costs nothing if wrong.
- Task 1: Ruling: the stated Node minimum becomes 22.22 — react-router 8 asks for 22.22.0 — costs nothing if wrong.
- Task 2: Ruling: `paths-ignore` stays, and CLAUDE.md and the plan now say a `mac-test/*` push needs a code change — ledger commits would otherwise cost a build each — costs a five-minute wait if someone forgets.
- Task 2: Ruling: `v0.0.1` is published from a frozen branch, `mac-test/v0.0.1`, not from the moving milestone branch — the project owner may publish hours later, when the milestone branch holds half-tested work — costs one extra branch to delete.
- Task 4: Ruling (for Task 7): a `vault.keys.json` that is not valid JSON or has missing or impossible fields is reported as `corrupt`, never as a wrong passcode or a raw error — costs a small edit if wrong.
- Task 6: Ruling: a change after a failed save retries on a 0 ms timer, not inside the call — the database cannot be exported in the middle of a transaction — costs nothing if wrong.
- Task 7: Ruling (amends R4): before dropping the key, `lock()` checks that the data file decrypts and the keys file is whole, and rewrites them from memory if not — spec section 3 makes losing data a failure — costs about 40 ms per lock.
- Task 7: Ruling (amends R6): with one of the two files missing the app shows the recovery path, not setup; only an interrupted setup (keys file alone, no snapshots) counts as "none", and its keys file is moved aside — setup over a lost data file would hide snapshots that can still be opened — costs a small edit if wrong.
- Task 7: Ruling: an altered character inside a wrapped key still reads as a wrong passcode. Accepted without a checksum: the other way in (recovery code or passcode) still works — costs a confusing message in a very rare case.
- Task 8: review of c5f5820..205798b approved; seven minors. Ruling: fix the ones a person would notice now (a hint when the two passcodes differ or are short, a message when the status cannot be read, logged settings read errors, print error hiding a later error, errors tied to their fields) — later screens copy these patterns — costs one short round.
- Task 8: Ruling: added copy: `The two passcodes do not match yet.`, and `At least 6 characters.` on the recovery form — the spec gives no text for either — costs a wording change if wrong.
- Task 9: Ruling: `PlainError` lives in `src/main/plain-error.ts`, outside the plan's file list — it keeps Electron out of the repo layer — costs nothing if wrong.
- Task 10: Ruling: a failed lock keeps its banner until a lock works; a failed save clears on the next save — otherwise Lock can seem to do nothing — costs a wording change if wrong.
- Task 12: Ruling: a restore checks the typed secret against the backup before it changes anything — the plan replaced the data first, so a typo would have swapped it — costs nothing if wrong.
- Task 12: Ruling: the restore field also takes the recovery code — the panel's own note promises that — costs a small edit if wrong.
- Task 12: Ruling: if the backup before an upgrade fails, the upgrade goes on, with the failure shown: a snapshot is always taken first — otherwise an unplugged drive would lock her out — costs one missing backup.
- Task 12: Ruling: a hanging backup folder holds a quit for at most 15 seconds — costs one missing backup.
- Task 12: Ruling: pruning keeps every backup of the current day — "newest per day" taken literally would delete this morning's backup when she presses Back up now, and two listed tests expect both — costs a little disk space.
- Task 13: Ruling: new channel `export:checkPasscode`, so a wrong passcode is told before the folder window opens — costs nothing if wrong.
- Task 14: Ruling: choosing a new backup folder makes a backup there at once if that folder has none from today — the old folder may be the one that failed — costs one extra backup.
- Task 14: Ruling: a new backup folder also gets a backup when the last one failed — otherwise the warning would stay although the folder is fixed — costs one extra backup.
- Ruling: restoring while unlocked first makes an ordinary backup, and stops if it cannot — the newest work was otherwise only in a hidden folder — cost if wrong: one extra backup per restore.
- Ruling: a second copy of the keys file is added now, before real data — one damaged small file could lock her out for good — cost if wrong: one more small file to keep in step.
- Ruling: replacing a lost recovery code is left to Milestone 1 — the spec is silent, and no real data exists yet — cost if wrong: until then a lost paper code cannot be replaced.
- Ruling: splitting src/main/index.ts (backup timing, and lock-before-quit with the save-status flags) is the first task of Milestone 1, not done here — no behaviour change, and it would collide with work already started — cost if wrong: a little more merging.
- Ruling: a readable first keys file always wins over its copy, even if altered bytes make it refuse the right passcode — trying the copy could let an old passcode back in; the recovery code still works — cost if wrong: a confusing message in a very rare case.
- Ruling: a backup folder that can be read but not written blocks a restore from Settings — newest work is never replaced without a backup; the locked and first-run screens can still restore from it — cost if wrong: an extra step in a rare case.

### Deferred minors

"Carried to" items were done in the task they name.

- Task 1: minor (carried to Task 10): no test shows that a second copy brings the first window forward.
- Task 1: minor (carried to Task 8): no test shows that the preload loaded; bundle the preload's imports (`externalizeDeps: false`) before it grows.
- Task 3: minor (deferred): a page could still open a WebRTC TCP connection to this same Mac (127.0.0.1); nothing leaves the Mac. The test title claims more than UDP.
- Task 3: minor (deferred): the net-log test matches "local" loosely and reads only host and url fields.
- Task 5: minor (deferred; the async half was fixed in the final round): `transaction` does not reject an async function; `all` and `get` ignore statements after the first.
- Task 6: minor (carried to Task 7): call `onSaved` without awaiting it, so it can never stall the save queue; clear temporary files a crash left in `snapshots/`.
- Task 6: minor (deferred): a drive that refuses to fsync a folder would make every save look failed. The data file lives on the Mac's own disk; backups must not use `writeFileAtomic` on the backup folder without thinking of this.
- Task 7: minor (deferred): one faulty event listener stops the ones after it; repeated failed upgrades fill the newest-ten snapshots with copies.
- Task 9: minor (carried to Task 10): an old query error can outlive its question; a window made after a failed save misses the message; the date on Today goes stale past midnight.
- Task 9: minor (deferred): a second click on the same row while the first is running is dropped; the kill test's count does not wait for the list (the test's last check still proves the saved task).
- Task 10: minor (deferred): no test for the query error fix (no screen changes its question yet); the tray makes Chromium print D-Bus lines on Linux.
- Task 12: minor (deferred to the first milestone with attachments): a restore reads all attachments into memory, without a time limit of its own, and a quit deadline that passes during that read could cut the replacement short (the copy aside exists by then).
- Task 13: minor (deferred to the roster import): CSV values that start with `=`, `+`, `-` or `@` are read as formulas by spreadsheet apps.
- Task 14: minor (for the final review to weigh): a passcode change alone does not lead to a quit backup; no test for a failed keys-file write in the passcode change; a fixed 500 ms wait in settings.spec.ts; two quick edits of the idle minutes can leave the field showing the unsaved one.
- minor (deferred): Settings lists only the current backup folder; an older folder needs the setting changed first.
- minor (deferred): deleting a task has no undo.
- minor (deferred): reopening the app during a slow quit (up to 15 seconds) shows nothing.
- minor (deferred): text typed but not submitted is lost at auto-lock; decide before the longer notes of Milestone 2.
- minor (deferred): pre-restore folders are never cleaned up.
- minor (deferred): in rare timing a change made during the backup before a restore is only in the app's own folder, not in the Settings list; the second backup after the lock has no failure test, and unlocking by hand during it shows no message.
- minor (deferred to the first milestone with attachments): the 15 second limit on the backup before a restore may be too short.
