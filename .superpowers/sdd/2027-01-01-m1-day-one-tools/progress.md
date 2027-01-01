# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m1-day-one-tools.md

Spec: docs/superpowers/specs/2027-01-01-teachers-helper-design.md (read). This file covers the foundation (F1-F3) and the joins (J1, J2).
The tracks keep `progress-a.md`, `progress-b.md` and `progress-c.md`. Milestone branch: `m1-day-one-tools`.

## Pre-flight scan

| Tasks | Produced against consumed | Found |
|---|---|---|
| M0 14, F1 | `ipc-contract.ts` | F1 waits for M0 Task 14 |
| M0 13, F1 | Export tests list every table and the `task.csv` header | F1 updates both; listed in its files |
| F1, F2 | `Task`, `SafetyStep`, `LabContent` used by the contract files | Agree |
| F1, A1 | Stars, `updateTask`, links | Agree |
| F1, A2 | `starter_seed`, checklist tables | Agree |
| F1, C1-C4 | Lab tables, `labRecordSchema`, `safetySteps` | Agree |
| F1, C3 | `addTask` with `source`, `labRunId`, `prepDaysBefore` | Agree |
| F2, F3 | `FeatureContext.printer` exists before the printer | Stub in F2, replaced in F3 |
| F2, A2, C1 | `onDay` must have run before Today is asked for | P1 |
| F2, A5 | `reminderTime` | Agree |
| F2, B2 | `pathsOf`, rescans on `onDay` | Agree |
| F3, A4, C4 | `html`, `Printer.output`, `testHooks.pdfs` | Agree |
| F3, B4 | `unpdf`, `fflate` in the lock file | F3 adds both |
| A2, C1 | Both seed at the first unlock, so the first unlock is a change | P2 |
| B2, C5 | File names made safe twice | On purpose; J1 makes it one |
| A, B, C | Shared files | None, by the ownership table |

Each task against itself: arithmetic in A1, A2, B1, C3 worked by hand, agrees. Tests given only as a comment in A5, B2, B4 and C1 name their cases and outcomes; the implementer writes them out.

### Rulings

- P1 Ruling: `DayWatch.unlocked()` runs before `vault:state` is broadcast to the windows — otherwise Today could be drawn without the checklist that starts that day — costs nothing if wrong.
- P2 Ruling: a Milestone 0 test that counts backups or saves after first run may be changed to allow for the starter content being added, but never to check less — costs nothing if wrong.
- P3 Ruling: `setNow` in the test hooks moves `ctx.clock` only, not timers or auto-lock — costs a test edit if wrong.
- The plan's section "Choices made where the spec is silent" counts as rulings of this ledger.

## Tasks

- Starter content merged at 0fd5bde (all nine labs). Trial kit (build plan item 13) merged at the start instead of at J1; a change to `labContentSchema` needs `npx vitest run src/main/handoff -u`.
- Ruling: equipment keeps only `perGroup`. One for the whole class is written as a fraction and rounded up per section — at most one thing too many on a prep sheet — costs a schema change in three places if wrong.
- Task F1: complete (commits 39ae44a..b063dcc, review clean)
- Task F1: Ruling: notes are kept as typed; a finished task cannot be starred; a link to something that is gone is refused — costs nothing if wrong.
- Task F1: minor (carried to F2): changing a task that is gone must say so; a test of the cascades in migration 2, which cannot be edited once pushed to the milestone branch.
- Tracks: deleting a unit or lab clears task links, so announce `task` as changed too.
- Task F2: review of 401703b..0448e99 found one Important, plan-mandated: nothing records when a task was finished, which A1 needs.
- Task F2: Ruling: `done_at` is added to migration 2 itself, not as version 3 — no data file has been opened with version 2 yet, since the milestone branch does not exist — costs nothing if wrong.
- Task F2: Ruling: the four minors go into the same round, because the tracks cannot edit those files — costs one short round.
- Task F2: fix round 1/5 (5 addressed, 0 open; commits f8564fd..a688e44)
- Task F2: complete (commits 401703b..a688e44, review clean)
- Task F2: Ruling: `createHashRouter` in place of `<HashRouter>`, so that C1 can ask before changes are lost — costs nothing if wrong.
- Tracks: search box labels must be unique, so name the course, "unit" or "lab". A task finished under version 1 has no finish time: sort those last. Nothing announces a new library folder: compare it at `library:get` and on window focus. New handlers must pass `requiresUnlocked: true`. `setNow` stops the clock.
- Task F2: minor (carried to F3): a stray duplicate comment above `App()`; the rest of the suite plus the packaged app run in F3.
- Milestone 0 merged up to its final review fixes (d0de41a).
- Task F3: review of b6509f6..c146095 approved, six minors. Ruling: fix them in one round, since the tracks cannot edit these files — costs one short round.
- Ruling: two things Milestone 0's final review left are added here as F4 (split `src/main/index.ts`: backup timing, lock before quit) and F5 (`Make a new recovery code` in Settings). Neither touches a track's files, so they run beside the tracks — costs nothing if wrong.
- Task F3: fix round 1/5 (7 addressed, 0 open; commit 3de9c12)
- Task F3: complete (commits b6509f6..3de9c12, review clean)
- Task F3: minor (carried to F4): a PDF that hangs while being made can use up the quit limit and cost the quit backup; give the making a limit of its own.
- Task F3: for the Mac checklist (J2): whether macOS asks about the folder when a PDF is saved.
- The milestone branch starts here. From now on migration 2 is never edited.
- Task F4: complete (commits df8cf1d..127a887, review clean)
- Task F4: minor (for the whole-branch review): writing a PDF to a folder that does not answer can still use up the quit limit.
- Joins: Track A edits one line each in `e2e/persistence.spec.ts` and `e2e/smoke.spec.ts`; leave them to it. The `.task label` rules in `base.css` have no user once Track A is joined: take them out at J1.
- Task F6 (asked for by Track A): `Backups.status().lastOkAt` must be right after reopening the app on a day that already has a backup.
- Task F5: complete (commits 127a887..fb8a604 and e7c3c11, review clean; the second commit, wording and a queued-behind-a-lock check, read by the managing session)
- Task F5: Ruling: the code page tells her to keep the old code until the new one is saved, and printed sheets carry the date — a sheet whose code was never saved would otherwise look valid — costs a wording change if wrong.
- Task F5: minor (deferred to J1): `vault:checkPasscode` and `export:checkPasscode` do the same.
- Task F6: complete (commit 3419bc7, diff read by the managing session)
- J2: `main` has no green Mac run yet: the one at 59e14ee was cancelled for lack of a free Mac, though the same code passed at 61bcbd2. `v0.2.0` may be published only after a green Mac run on `main`.
- Join 1: Track C, tasks C1 to C3 (16c7545). 545 unit and 119 end-to-end tests pass. The Mac run at 476b1b6, before the join, is green.
- Join: the four other Claude draft types for Milestone 3 (05a79a0). No screen uses them. Unit tests only, since nothing on a screen changed.
- Asked for by Track A: `isRealDate` refuses years outside 2000 to 2100, since a date field takes "27" as the year 0027 and calls it valid. `yearHint` adds what to do about it. Ruling: the range — she plans this year and the next — costs one line if wrong.
- J1: `src/main/features/labs/runs.ts` refuses such a year through `isRealDate`, but without the hint: add `yearHint` there, and to the school dates.
- J1: from `progress-c.md`: unit picker, unit name and unit filter with Track B's `library:get`; a prep task due weeks ahead must be findable on Today as the plan page says.
- J1: Checklists in the search box; consider a task's unit or lab on every row; the shared `folderName`.
- J2, for the Mac checklist, from Track A: is the data-handling summary one page; does the notification appear in an unsigned build, and does a click open the app; does locking take a notification that names a task away; if the permission question swallowed the first reminder, try the next day.
- The Mac run at ec31221 (Join 1) is green.
- When Milestone 1 is on `main`, tell the threads "Build the students milestone" and "Prepare the other Claude drafts" (early Milestone 3 pieces, `claude/project-thread-s839ru`, kept out of this milestone; `v0.2.0` ships without the Claude skill).
- Join 2: Track A, all of A1 to A5 (7fc3ab4). The merged code is the same as Track A's tip, where all 144 end-to-end tests passed (one sentence on Today changed after that run, and today.spec.ts passed again). Here: lint, type check, unit tests and the packaged app passed.
- J1, from Track A: save one real link from a task to a unit; the data-handling summary describes the search index, the library and the reminder, so reword it if one is cut; move `features/labs/Question.tsx` to `components`; watch `e2e/shell.spec.ts:66`, which failed once.
- Join 3: Track C, C4 and C5 (f3e35d8). 836 unit and 156 end-to-end tests pass.
- Ruling: masking tape counts once per run in the starter labs, not per section — five sections share a roll, and the spare makes it two — costs three words if wrong. It is the only reusable thing that was per section.
- Join 4: the data protection fixes (ff30171): a check on the recovery part of the keys file, page permissions refused, two Electron switches off. Code read by the managing session. 845 unit, 158 end-to-end and the 3 packaged tests pass on the join with migration 3.
- Ruling: the passcode minimum stays at 6 characters, as the project owner decided.
- Ruling: migration 3, `unfinished edits`, adds `draft(key, content, updated_at)` with `src/main/repos/drafts.ts`. Track C asked for it: the app locks by itself after 15 minutes, and a half-written lab must not go with it. Milestone 2 takes version 4 — costs an unused table if wrong.
- Ruling: once the lab editor keeps its edits there, a quit or a closed window needs no question.
- J2, for the Mac checklist, from Track C: the real print and save windows; whether an exported lab page shows °C right when opened by double-click. J1: one place for safe file names (`fileBase`, `pdfName`, `folderName`).
- The run at 2f5500d failed in its Linux part (the Mac part passed): focus did not go into the task editor when its title was pressed again in the very moment focus had arrived. A true race in the app, not in the test. Fixed with a test that made it fail each time.
- J1, done ahead of Track B: one passcode check (`vault:checkPasscode`), the year hint for lab dates (the school dates have it), and the `base.css` rules without a user are gone.
- Join 5: Track B, all of B1 to B5 (4223e76). Lint and types clean, 1104 unit, 178 end-to-end and the 3 packaged tests pass.
- The runs at 52b32f9 failed only on the focus race that 1e3d963 fixed.
- Task J1 (the pieces together, without the pass over the screens): complete (commits 37bc30b..e739ccd, review clean, four minors carried to J1b). "On Today" in the lab page is true.
- Join 6: Track C, unfinished lab edits (5bea800). `useUnits` and `Question` now live in `hooks` and `components`. 1117 unit tests and 87 end-to-end tests (labs, Today, checklists, shell, the whole first day) pass; the full run comes after J1b.
- Task J1b: wording, spacing and keyboard order across the new screens, and J1's minors.
- Task J1b: review of 58b6e69..226dd38 approved, three minors. Fix round 1/5: those three, and the left-over focus request in `Export everything` and `Search inside files`.
- J1b: Ruling: the page that shows a new recovery code does not close on Escape — a stray key could drop a code she has just printed — costs nothing if wrong. Ruling: after a whole screen gives way to another, focus stays at the start of the new screen, as on every change of screen — costs a few keystrokes. Ruling: "please try again" stays in the two places the plan words that way.
- J1b: minor (deferred): a checklist's name on Today opens the top of Checklists; two missing units with equal names in one course look the same in menus.
- Join 7: steadier library tests (2e3c719), tests only. The run at 37bc30b failed on two of them in its Linux part; its Mac part is green.
- Task J1b: complete (commits 58b6e69..226dd38 and 35d6763; the fix diff read by the managing session)
- Task J2: `docs/mac-checklist-m1.md` checked label by label against the code and given the tracks' items (26 items now), iCloud and macOS 14 in `docs/install.md`, version 0.2.0. Next: the whole-branch review.
- Final review of 59e14ee..20e251e by two reviewers: nothing Critical, seven Important. Full run at 20e251e: 1118 unit, 198 end-to-end, 4 packaged, all passed. One fix wave.
- Ruling: a reminder time that is changed counts anew that day; otherwise one a day — "one notification a day at a time she sets" is about the settled time, and a new time that stays silent looks broken — costs a second notification on a day she changes the time.
- Ruling: the first commit, made on GitHub, carries the owner's account name as author. Left alone: rewriting published history is the owner's choice.
- Ruling: `secure_delete` goes on now, with one VACUUM for older data — deleted text must not go out in an export, and Milestone 2 depends on it — costs a little time at a save.
- Final fix wave: 67ef032..c260ae9, all eight points addressed, re-review clean, four minors. Ruling: the one-line minor (a `VACUUM` before each export) is taken at once, because `secure_delete` alone left 3 of 4,359 deleted texts behind in a test — costs a moment at each export.
- minor (deferred): the limit on hung disk work does not count folder scans, the trial of a new folder in Settings, or backups, so several at once on a dead drive could still hold up a save.
- minor (deferred): with three healthy pieces of library work under way, a click is told after 2 seconds that the disk does not answer.
- minor (deferred): "Only labs I have the equipment for" hides the natural selection lab until the sets of beans and kernels are checked off too.
- minor (deferred): allowing the Documents folder during setup means quitting, which starts setup over with a new recovery code. `docs/install.md` says so; the app does not.
- minor (deferred): data made with a version before the final fixes, as on the Windows test copy, keeps the old starter lab contents.
