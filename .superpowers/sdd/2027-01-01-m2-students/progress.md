# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m2-students.md

Spec: docs/superpowers/specs/2027-01-01-teachers-helper-design.md (read). This file covers the first wave (N1-N5), the foundation (F1-F5) and the joins (J1, J2).
The tracks keep `progress-p.md`, `-q`, `-g` and `-s`. Until F5 the work is on `claude/project-thread-0wl7bf`.

## Pre-flight scan

| Tasks | Produced against consumed | Found |
|---|---|---|
| N1, N2 | `plainName` | N2 runs after N1, by the same implementer |
| N1, F3 | `TypedName` in the people channels | Agree |
| N2, F3 | `CaptureReading<T extends { name: string }>` with `Tag` | Agree |
| N3, F3 | `Criterion`, `Level` inside `Rubric` | Agree |
| N3, F2 | Percent is never stored | Agree |
| N4, F3 | `Member`, `GroupSize` | Agree |
| N5, F1 | `Tone` lives in `draft.ts`; `people/types.ts` uses it | P1 |
| N5, F3 | `SheetContent` inside `ConferenceSheet` | Agree |
| F1, F2 | Tables, `starter_seed`, practice flags | Agree |
| F1, M1 | Migration number | Next free number; renumbered in F5 if taken |
| F2, F3 | `loadPractice`, `seedStarters`, `planSamples` | Agree |
| F2, practice content thread | `practiceClasses`, `practiceTime`, `readSample` | F2 starts from its own small class if the content is late |
| F3, F4 | `Attachments` used by `practice:load` before it exists | Stub in F3, made real in F4; F4's end-to-end test covers it |
| F1, F4 | `csv.ts`, `backup.ts` | Different files |
| F3, M1 joins | `App.tsx`, `Settings.tsx`, `FirstRun.tsx`, `index.ts` | M1's joining session may change them too; merged at each task's start |

Each task against itself: N3's sums, N4's group sizes, N5's dates and heights and F1's SQL (run against sql.js after migrations 1 and 2) were checked and agree.

### Rulings

- P1 Ruling: `Tone` is defined in `src/shared/people/types.ts` once F1 lands, and `draft.ts` imports it from there; until then N5 keeps its own — one definition — costs nothing if wrong.
- P2 Ruling: N1-N5 run side by side with F1, each in a git worktree of its own, although the skill runs one implementer at a time — they touch only new files, and the plan and the project owner ask for parallel work — costs a merge if wrong.
- The plan's section "Choices made where the spec is silent" counts as rulings of this ledger.

## Tasks

- Task N2: Ruling: a lone `a` or `i` without a dot is not an initial, and a near miss on a first name also reads the last name after it — `jordan a bit late` must not go to Jordan Adams by itself, and dictation writes `Jorden K.` — costs an extra choice now and then.
- Task N2: Ruling: `ana lab was messy` stays tagged Lab skills — the box shows the tag before she saves — costs a word in the text if wrong.
- Task F1: for P1 and P5: renaming or deleting a student must announce `task` as changed too, because Today shows the linked name.
- The migration stays version 3 unless Milestone 1 takes that number (told by its joining session 2027-01-01).
- The project owner chose "Leave a gap and list it separately" for missing work on the grade chart (2027-01-01).
- Tasks N3, N5: complete (commits 86900fb..cf73e46 on wave-b, review clean)
- Task N5: minor (deferred to S3): sentence cut can stop at "e.g."; comments without a topic never make a goal; `sources` can repeat, so no React keys from them.
- Task F1: review of 86900fb..e7abe05 approved, four minors. Ruling: a level must belong to its criterion in the schema itself; no CHECK lists, because a new value would need a table rebuild and the main process validates — costs nothing if wrong. The other two minors are fixed in the same round, since the version freezes at F5.
- For Track Q: `keep_apart`, `picked` and `group_member` are not tied to enrolment; leave out students who have left. For Track G: saving a rubric keeps the ids of its criteria and levels.
- Task N4: review found one Important: a single role never passes on. Ruling: students without a role last time come first — otherwise some never get one — costs nothing if wrong.
- Task F1: fix round 1/5 (4 addressed, 0 open; commit 0d1e6b0, diff read by the managing session). Task F1: complete (commits 86900fb..0d1e6b0)
- Task N4: fix round 1/5 (4 addressed, 0 open; commit 7f795b8, diff read by the managing session). Task N4: complete
- Task N2: review found that `one` was not certain: `jordan is late` chose Isaacs. Ruling: rule 2 is stricter, as the plan now says — a note on the wrong student is the worst failure — costs an extra choice now and then. Fix rounds 1 and 2 of 5: 9b49e8e, 58026eb.
- Task N2: for Q1: a student called Will or May makes `will call home` a note; the box must show clearly whose note it is.
- Task F2: complete (commits 1e25b20..e17e931, review clean, 5 minors). Carried to F3: sample size after conversion to JPEG, `sortNameOf` in practice.ts, a removal test with everything made while practising, a loose timing test, renamed tags.
- Data protection review (thread "Check how the app protects data"): three items. Ruling: 1) new keys as a separate step in Settings, task F6, no loss for an ordinary passcode change; 2) deleting student data and older copies was already P5; 3) the database's memory is overwritten at a lock, F6 — costs one more task.
- Ruling: every work sample has its own key in its row — new vault keys then need no rewriting of files, and backups can share them — costs a column.
- Ruling: `useAutoSave` takes the place of `beforeLock`, because Milestone 1 settled on saving while typing — costs under a second of typing at a lock from the menu.
- Milestone 3 (claude/project-thread-s839ru) takes migration version 4 and owns its own merging.
- Task N2: fix round 3/5 (5 findings of the re-review, among them `jordan b+` read as Brown; 2e4b80d, 0316389, 053a547). Re-review: no Critical or Important. Task N1, N2: complete.
- Ruling: in a pasted list with one cell too many, two cells are joined as last and first name — two last names are common, and she sees the list before it is saved — an unheaded extra column can read wrongly.
- Task N2: minors for Q1: saving as a task keeps the typed line, not the text left after the name. A last name that is a common word (Day) does not make the app ask after a near miss.
- Task F3: fix round 1/5 (73bacc5), re-review approved. Task F3: complete (fc5c41c..73bacc5)
- For P1: extends `classes:list` and the people Palette; labels of palette commands must be unique, so two classes of one name need telling apart; the `practice:*` handlers stay. For P3 and G: give `useAutoSave` a `target`, and test leaving the field and the page end to end. For Q2: replaces capture-window.ts; the small window has no banners, so it must show a failed save itself. For S4: leave `sample.key` out of the export. For P5: `removeAll` of the backups can throw.
- Ruling: a lone backup folder no longer holds the samples, `TH-attachments` beside it does — keeps backups small — someone who copies one folder by hand must take both; J1 says so in the install page.
- Ruling: the 30 days of a sample's file without a row start again after a restore — else restoring an old backup would delete newer samples at once.
- Parked: a damaged shared file of the right length replaces a good local one at a restore; the copy set aside still has it. Two Macs on one backup folder could remove each other's files while it syncs.
- Milestone 1 took data version 3 (`draft`), so students are version 4 and Milestone 3 has 5.
- Task F6: Ruling: after a lock the SQLite program's memory, its database file, the data key and the plain buffers the vault made are overwritten. Out of reach: text JavaScript itself copied (what she typed, rows that were read, passcodes), and small pieces that Node's decryption and JavaScript free without clearing. Quitting ends them all.
- Task F6: Ruling: the new backup is made before the earlier ones are deleted, and none is deleted if it fails — she is never without a backup — costs her a second try when the folder is not there.
- Task F6: Ruling: a restore first keeps the keys that are there as `vault.keys.kept-*`, then puts the backup's keys and last its data in place; keys already waiting stay until then — an unlock tries them all, so no crash leaves data without its keys — costs one more file name for an unlock to know.
- Task F6: Ruling: a backup waits up to 5 seconds while the keys and the data are being changed, and then fails with a sentence — else it could pair old data with new keys — costs a backup in that rare case.
- Task F6: Ruling: keys that are not needed after a cut-short change are renamed to `vault.keys.interrupted-*`, not deleted; `Vault.removeSetAside()` deletes those, the copies from before a restore and damaged data files. For P5: call it too.
- Task F6: Ruling: with "Someone may know my passcode" the new passcode must differ from the current one — the same one would protect nothing.
- Task F6: minor (deferred): `vault.ts` is long; what reads, mends and replaces the keys files could move to a file of its own.
- Task F4: fix rounds 1 to 4 of 5 (5c0f917, e5ebcc7, 3cb8b41, 537910f, e2e1e72), re-reviews approved; the last two small items read by the managing session. Task F4: complete
- Task F6: fix round 1/5 (9de45b4, ac8bef6), re-review approved; its one new minor (kept keys go into the copy aside) fixed at the merge, with a test. Task F6: complete
- For P5: `Vault.removeSetAside()`, `Vault.renewSnapshots()`, `Backups.removeAll()` (can throw), and `attachments/owed.json` must go too.
- Merged Milestone 1 at version 0.2.0: 1527 unit tests, the whole end-to-end suite and the packaged run pass.
- Task F5: merged `main` at 5285134 (version 0.2.0). 1544 unit, 219 end-to-end and 4 packaged tests pass. Ruling: `m2-students` is held back until the project owner has tried and published 0.2.0, because the Windows test copy would jump to it and raise its data to version 4; the tracks start from the joining branch — costs a rename of the base later.
- Ruling: `secure_delete` and the other settings are set again after each export, as Milestone 1 does, although sql.js 1.17 keeps some — costs nothing.
- PAUSED 2027-01-02 to save usage. Resume F5 here: everything is pushed at 6a60e9a, and the Mac run of `mac-test/m2` at that commit was started and its result not yet read (`scripts/wait-for-ci.sh mac-test/m2`). If green, F5 is done except pushing `m2-students`, which waits for 0.2.0 to be published. Then start the tracks from the joining branch, two at a time: P and G first, then Q and S.
- Resumed 2027-01-02. 0.2.0 is published. The Mac run at 6a60e9a failed on one test, the search box opening again in the moment it closes; `main` had fixed that in 10ea74d, now merged. Tracks P and G are started; Q and S wait for their join.
- Asked for by Track G: unfinished rubric edits, `rubrics:get`, `comments:accept`, `Printer.saveFile`. By Track P: `RosterEntry` with an id for a student who is there already, `former` in `classes:get`, undo of a deleted note or contact. All added on the joining branch. Ruling: a deleted note is held in the main process for five seconds or until a lock, whichever is first — costs nothing.
- Mac run at 2a259c8: one failure, a race in `persistence.spec.ts` between the test and the last save of first run. The test now waits its turn.
- Ruling: a practice class gets " (practice)" after its name where a class of hers has that name — no two classes may share one — costs nothing.
- Runs at abe1631: the Mac part is green with all tests. The Linux part stopped at one library test that compared a timer with the clock to the millisecond; the test is fixed. Everything else of the Linux part passed at 2a259c8, and nothing but that test and the two small changes of abe1631 came after.
- Task F5: complete. `m2-students` is pushed. Tracks P and G are running; Q and S start when P and G are joined.
- Joined Track G (a93c6f1). Ruling: `isScoreFinal` in `features/people/final.ts` is the one answer for P3 and S3: the classes the student is in now, one Final is enough; else the classes they left; after a deleted class it is not final — costs one function if wrong.
- For J1: `useKeptEdit` and `momentText` to shared places, labs using them.
- Joined Track P (8fb673d). `backup.ts` logs error codes only, as P asked.
- Mac run at 0d8321e: 285 of 286; `slips.spec.ts` pressed Ctrl+K, which is not the shortcut on a Mac. Fixed in the test.
- Found by Track S: when memory runs short, Chromium writes the Blobs of a page to `blob_storage` in the app's folder, unencrypted. Shown by a test first. Ruling: every window uses the in-memory session of `security/app-session.ts` (`partition: APP_PARTITION`), with the same network block and refusals; the default session keeps both too — nothing in the app relied on Chromium's own storage — costs one line per window. A new window must name the partition, or its page is not served.
- Run at f20b847: the Mac part is green with all tests. Linux 287 of 288: `library-files.spec.ts` left the unit's page within the half second in which a message counts as not seen, so the message stayed, as designed. The test now waits that long.
- Joined Track S (42e277e). Whole runs at the join: 1,969 unit tests, 316 end-to-end tests, lint and type check clean. Its items for J1 and J2 are in `progress-s.md`.
- Mac run at e9d5fe3 (track S): `library.spec.ts` lost a race with the page's own look for the folder, which took the button away before the click. Fixed in the test.
- For J1: `features/library/index.ts` looks through the folder when any window gets the focus; it should be the main window only, now that there is a capture box.
- Run at 42e277e: Mac 315 of 316, where the end of first run took over 5 s on a slow machine (23 minutes for the whole run); Linux stopped at a unit test that gave a process 100 ms. Both are limits of the tests: now 15 s and 500 ms.
- Joined Track Q (4590069) at a9e0c89. Lint and type check clean, 2,072 unit tests. Read dcb6e67, the commit no fresh reviewer had seen: nothing found. Ruling: the whole end-to-end run of this join is left to GitHub's machines (`mac-test/m2`), and `m2-students` follows when it is green; the next whole run here is at the end of J1 — saves a repeat — costs a later finding.
- J1 is split. Ruling: J1a puts doubled code together and mends small things between the tracks, J1b writes the core-loop test, the data summary and the docs — each can be judged on its own — costs nothing.
- Run at a9e0c89: the Mac build failed, because a Mac takes `Timer.tsx` and `timer.ts` for one module (so does Windows). Renamed to `timer-state.ts`, and a unit test now refuses such pairs. On Linux 361 of 363: a test pressed Enter before the closed dialog was gone, and the display of the runner started anew between two programs (`-noreset` now).
- Task J1a: first version f26d88c..610dce8, in review.
- Ruling: the lab editor keeps saving only after a pause, while the rubric editor also saves on leaving a field (`sendOnLeave`) — no change of Milestone 1 without need — costs one line later.
- Task J1a: complete (f26d88c..610dce8, review approved; its one minor, a test that counted only half of the queries, mended).
- Run at 980708f: Linux green, packaged app too. Mac 357 of 363, all six in the tests: the tip about dictation is right on Apple silicon; a Mac takes the focus from one window before it gives it to the next, which the shield in `openCapture` did not allow for; a Mac lets two apps have one shortcut and says nothing; a long timer test needed more than 30 s.
- For J2's Mac checklist, settled: a Mac does not report a shortcut that another app has. The sentence "Another app is using that shortcut" shows only where the system says so.
- Task J1b: first version 07a4838..d7c3a5a. It found that a backup started during a deletion kept copies of the samples: fixed. Review: three Important (the data page leaves out keep-apart pairs, groups, roles and picks; its sentence that the app asks to leave out health and the like is true of the note form only; Undo by criterion goes back to the old criterion), two Minor. Fix round 1/5.
- Ruling: the help line about health, accommodations and discipline comes into quick capture and the contact form, rather than a weaker sentence on the page — the spec wants it kept out everywhere — costs a line in the box.
- Ruling: the scores file carries no practice line, as a line would break the file for a spreadsheet; its name says the class — an exception to the constraint — costs nothing with made-up students.
- Task J1b: fix round 1/5 (8fb6648, 137c09e), all five points, each with a test that failed first; diff read by the managing session, which put one sentence back on the data page (an older backup opens with the code it was made with). Task J1b: complete (07a4838..HEAD of that round).
- Deferred from J1b: typed text goes without a question in the assignment form, "Save to the bank" and the task editor on Today; new keys leave the keys of older work samples as they are, so an old passcode with an old backup still opens those, which the page says of old backups as a whole.
- Task J2: `docs/mac-checklist-m2.md` written, version 0.3.0.
- Whole end-to-end suite here at 5dc1376: 369 passed, 1 skipped; packaged app 4 passed.
- Whole-branch review (d99e557..5dc1376): no Critical; one Important (the checklist named a button that is elsewhere), six Minor. All seven mended by the managing session, each change of the app with a test: comments of work only begun stay out of a conference draft; a quit waits for the files of a deletion, and a file that stays is said as such; the practice class can be loaded in Settings beside classes of hers; half-typed rubrics of the practice class go with it.
- Mac run at 60f2a14: 364 of 367. A probe on the Mac showed that a click elsewhere hides the capture box as it should; the tests failed because the app of a test beside them was in front. They now bring their own app to the front.
- For Milestone 3, from the review: settle before it that a surname or a lower-case name can get into the comment bank (G2), because the bank outlives "Delete all student data" and its topics are planned for requests to Claude.
- Open question for the Mac checklist: whether a print window asked for just before class view can come up on the projector.
