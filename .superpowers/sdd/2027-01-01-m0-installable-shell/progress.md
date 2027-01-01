# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m0-installable-shell.md

Spec: docs/superpowers/specs/2027-01-01-teachers-helper-design.md (read). Branch: `m0-installable-shell`, from `main` at 544291d.
Briefs, reports and review packages sit beside this file and are not versioned.

## Pre-flight scan

### Pairs of tasks that share a file or an interface

| Tasks | Produced against consumed | Found |
|---|---|---|
| 1, 2 | `launchApp`, `relaunch`, `launchSecondCopy`; `playwright.config.ts` | Agree. Task 2 adds `TH_APP_PATH` to all three |
| 1, 3 | `index.ts`, `createMainWindow` | Agree. The page URL moves to `app://bundle/index.html` |
| 1, 10 | `platform.ts` arrives in Task 10, but start-up code often reads `process.platform` | R1 |
| 1, 9 | Quit: Task 1 relies on Electron's default quit, Task 9 adds the flush | Agree |
| 2, 9 | `smoke.spec.ts` runs `completeFirstRun` on the packaged app, where test hooks are absent | R2 |
| 2, 10 | `ci.yml` and `electron-builder.yml` gain the tray image | Agree |
| 2, 3-15 | The Mac job is run only at Tasks 2 and 15 | R3 |
| 3, 8, 11 | `__thTest` is added to, never recreated | Agree |
| 4, 7 | Key file and envelope signatures | Agree |
| 5, 7 | `Db`, `migrate`, `NewerVersionError` | Agree |
| 6, 7 | `flush({snapshot:true})` with nothing unsaved starts no write, but every lock and quit must leave a snapshot | R4 |
| 6, 10 | A snapshot failure would raise the "not saved yet" banner although the data file was written | R5 |
| 7, 8 | `create` throws when either file exists; `state()` is `none` when only one does | R6 |
| 7, 8, 12 | On `corrupt` after a recovery code, the restore reuses "the passcode just entered" | R7 |
| 7, 11 | Sleep and screen lock can both ask for a lock at once; `lock()` can reject | R8 |
| 7, 12 | `beforeMigrate` is the backup trigger | Agree |
| 8, 12, 14 | First run, Unlock and Settings label text | Agree. One exact `Passcode` field is on screen at a time in each test |
| 8, 14 | `About` shows a version; no channel supplies it | R9 |
| 9, 12 | Quit order: lock and flush, then the backup if something changed | R10 |
| 12, 13, 14 | `Settings.tsx` is built up by three tasks in turn | Agree |
| 13, 7 | `exportAll` is asynchronous, `Vault.read` is not; a lock could close the database partway | R11 |

### Each task against itself

| Task | Found |
|---|---|
| 1 | The plan's tests use `any` and unchecked array reads: R12 |
| 2 | On a tag, electron-builder can try to publish by itself: R13 |
| 3 | Agrees. Tests fail before the block, as written |
| 4 | Agrees. 9 tests listed, 9 expected; the normalizing example works out |
| 5 | Agrees. 5 tests |
| 6 | 12 tests, arithmetic checked. `delayMs` 300 cannot put a change on disk within 300 ms: R14 |
| 7 | Agrees. 11 tests |
| 8 | A count is read straight after a click that crosses processes: R15 |
| 9 | Agrees |
| 10 | Agrees |
| 11 | Agrees |
| 12 | 38 seeded backups, 31 kept, oldest 2027-04-15: checked. No text says who calls `prune`: R10 |
| 13 | Agrees. 3 files counted |
| 14 | Agrees. Folder rows must be table rows, since the test looks them up by `row` |
| 15 | Agrees |

### Rulings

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

## Tasks

- Task 1: complete (commits 6932a0e..d454a7f, review clean)
- Task 1: Ruling: the stated Node minimum becomes 22.22 — react-router 8 asks for 22.22.0 — costs nothing if wrong.
- Task 1: minor (carried to Task 10): no test shows that a second copy brings the first window forward.
- Task 1: minor (carried to Task 8): no test shows that the preload loaded; bundle the preload's imports (`externalizeDeps: false`) before it grows.
- Task 2: complete (commits 0b05021..2d0114f, review clean after wording fixes). Mac run: https://github.com/hjzaradich/teachers-helper/actions/runs/53171820410
- Task 2: Ruling: `paths-ignore` stays, and CLAUDE.md and the plan now say a `mac-test/*` push needs a code change — ledger commits would otherwise cost a build each — costs a five-minute wait if someone forgets.
- Task 2: Ruling: `v0.0.1` is published from a frozen branch, `mac-test/v0.0.1`, not from the moving milestone branch — the project owner may publish hours later, when the milestone branch holds half-tested work — costs one extra branch to delete.
- Task 2: note for Task 3: Electron on Linux tried to reach redirector.gvt1.com, probably for a spell-check dictionary.
- Task 3: complete (commits bfacbed..7dd0036, review clean)
- Task 3: minor (deferred): a page could still open a WebRTC TCP connection to this same Mac (127.0.0.1); nothing leaves the Mac. The test title claims more than UDP.
- Task 3: minor (deferred): the net-log test matches "local" loosely and reads only host and url fields.
- Task 3: check on the next Mac run: the background-traffic tests pass there.
- Task 4: fix round 1/5 (3 addressed, 0 open — wrapped key and salt sizes checked; commits 52e5451..b3bc50b)
- Task 4: complete (commits cedf724..b3bc50b, review clean)
- Task 4: Ruling (for Task 7): a `vault.keys.json` that is not valid JSON or has missing or impossible fields is reported as `corrupt`, never as a wrong passcode or a raw error — costs a small edit if wrong.
- Task 5: complete (commits 92d41f8..6a96ba2, review clean)
- Task 5: minor (deferred): `transaction` does not reject an async function; `all` and `get` ignore statements after the first.
- Task 5: check at Task 9: the packaged app loads sql.js.
- Task 6: complete (commits 2ffae53..0642a68, review clean)
- Task 6: Ruling: a change after a failed save retries on a 0 ms timer, not inside the call — the database cannot be exported in the middle of a transaction — costs nothing if wrong.
- Task 6: minor (carried to Task 7): call `onSaved` without awaiting it, so it can never stall the save queue; clear temporary files a crash left in `snapshots/`.
- Task 6: minor (deferred): a drive that refuses to fsync a folder would make every save look failed. The data file lives on the Mac's own disk; backups must not use `writeFileAtomic` on the backup folder without thinking of this.
- Milestone: `v0.0.1` published by the project owner on 2027-01-01 and checked: pre-release, two files. https://github.com/hjzaradich/teachers-helper/actions/runs/53175617412
- Task 7: review round 1 found one Important: `lock()` drops good data in memory without noticing that the files on disk were damaged or removed meanwhile.
- Task 7: Ruling (amends R4): before dropping the key, `lock()` checks that the data file decrypts and the keys file is whole, and rewrites them from memory if not — spec section 3 makes losing data a failure — costs about 40 ms per lock.
- Task 7: Ruling (amends R6): with one of the two files missing the app shows the recovery path, not setup; only an interrupted setup (keys file alone, no snapshots) counts as "none", and its keys file is moved aside — setup over a lost data file would hide snapshots that can still be opened — costs a small edit if wrong.
- Task 7: Ruling: an altered character inside a wrapped key still reads as a wrong passcode. Accepted without a checksum: the other way in (recovery code or passcode) still works — costs a confusing message in a very rare case.
- Task 7: minor (deferred): one faulty event listener stops the ones after it; repeated failed upgrades fill the newest-ten snapshots with copies.
- Task 7: fix round 1/5 (3 addressed, 1 open — a test checked the wrong snapshot; commits 07a4027..4e72db9)
- Task 7: fix round 2/5 (1 addressed, 0 open; commit 8533919, test only, checked by the managing session against the implementer's failing-first proof)
- Task 7: complete (commits c5ddd1f..8533919, review clean)
- Milestone: the install trial `v0.0.1` opened on the teacher's Mac on 2027-01-01. The signing fallback is not needed.
- Task 8: review of c5f5820..205798b approved; seven minors. Ruling: fix the ones a person would notice now (a hint when the two passcodes differ or are short, a message when the status cannot be read, logged settings read errors, print error hiding a later error, errors tied to their fields) — later screens copy these patterns — costs one short round.
- Task 8: Ruling: added copy: `The two passcodes do not match yet.`, and `At least 6 characters.` on the recovery form — the spec gives no text for either — costs a wording change if wrong.
- Task 8: for the Mac checklist (Task 15): the real print window, including Cancel, and the folder window.
- Task 8: polish round (7 minors, 0 open; commit 7c7ecf9, diff read by the managing session)
- Task 8: complete (commits c5f5820..7c7ecf9, review clean)
- Task 9: complete (commits 7cf06ea..6c74e38, review clean)
- Task 9: Ruling: `PlainError` lives in `src/main/plain-error.ts`, outside the plan's file list — it keeps Electron out of the repo layer — costs nothing if wrong.
- Task 9: minor (carried to Task 10): an old query error can outlive its question; a window made after a failed save misses the message; the date on Today goes stale past midnight.
- Task 9: minor (deferred): a second click on the same row while the first is running is dropped; the kill test's count does not wait for the list (the test's last check still proves the saved task).
- Task 9: for the Mac checklist (Task 15): shutting down or logging out while the app is open.
- Task 10: complete (commits 1bc8967..648121c, review clean; three minors fixed in 7c42122, diff read by the managing session)
- Task 10: Ruling: a failed lock keeps its banner until a lock works; a failed save clears on the next save — otherwise Lock can seem to do nothing — costs a wording change if wrong.
- Task 10: 648121c lets the app save on Windows, for the project owner's own test copy (asked for on 2027-01-01). `isWindows` is in `platform.ts`, so the rule about `process.platform` holds.
- Task 10: minor (deferred): no test for the query error fix (no screen changes its question yet); the tray makes Chromium print D-Bus lines on Linux.
- Task 10: for the Mac checklist (Task 15): closing and quitting from full screen, log-out with the window hidden.
- CI: the `mac-test/m0` run at 205798b was cancelled by GitHub after 15 minutes without a Mac machine; nothing ran. Repeated at 6f891b9.
- CI: the `mac-test/m0` run at 6f891b9 failed on GitHub's Mac in two window-size tests: that machine's screen is too short for 900x700. 41 others passed, including the network tests from Task 3. Plan fault, corrected to 850x620 in d47682f.
- Task 11: fix round 1/5 (1 addressed, 0 open — a failed sleep lock is retried at the next poll; commit a2ab06f, diff read by the managing session)
- Task 11: complete (commits b552f2a..d47682f, review clean)
- Task 11: for the Mac checklist (Task 15): locking when the screen locks, and after the idle limit.
- Task 12: Ruling: a restore checks the typed secret against the backup before it changes anything — the plan replaced the data first, so a typo would have swapped it — costs nothing if wrong.
- Task 12: Ruling: the restore field also takes the recovery code — the panel's own note promises that — costs a small edit if wrong.
- Task 12: Ruling: if the backup before an upgrade fails, the upgrade goes on, with the failure shown: a snapshot is always taken first — otherwise an unplugged drive would lock her out — costs one missing backup.
- Task 12: Ruling: a hanging backup folder holds a quit for at most 15 seconds — costs one missing backup.
- Task 12: Ruling: pruning keeps every backup of the current day — "newest per day" taken literally would delete this morning's backup when she presses Back up now, and two listed tests expect both — costs a little disk space.
- Task 12: review round 1 found two Important: a backup copied a file damaged on disk and could later replace the good one; a restore that failed at the last file left the new keys file beside the old data. Six minors.
- Task 12: fix round 1/5 (8 addressed, 0 open; commit 3700028)
- Task 12: complete (commits 034a245..3700028, review clean)
- Task 12: minor (deferred to the first milestone with attachments): a restore reads all attachments into memory, without a time limit of its own, and a quit deadline that passes during that read could cut the replacement short (the copy aside exists by then).
- Task 12: for the Mac checklist (Task 15): none beyond the plan's item 12.
- CI: GitHub had no free Mac machine for the run at d47682f either. Repeated at 3700028.
- Milestone: on 2027-01-01 the project owner approved merging finished work and making technical decisions without asking. CLAUDE.md and docs/handoff.md say so.
- CI: green on GitHub's Mac at 3700028 (tasks 1 to 12): https://github.com/hjzaradich/teachers-helper/actions/runs/53185759041
- Task 13: fix round 1/5 (1 Important and 3 minors addressed, 0 open — the passcode check could reopen a vault that was locking; commit 9b8733f, diff read by the managing session)
- Task 13: complete (commits aa0d757..9b8733f, review clean)
- Task 13: Ruling: new channel `export:checkPasscode`, so a wrong passcode is told before the folder window opens — costs nothing if wrong.
- Task 13: minor (deferred to the roster import): CSV values that start with `=`, `+`, `-` or `@` are read as formulas by spreadsheet apps.
- Task 14: Ruling: choosing a new backup folder makes a backup there at once if that folder has none from today — the old folder may be the one that failed — costs one extra backup.
- Task 14: complete (commits eca6754..c1ac18a, review clean)
- Task 14: Ruling: a new backup folder also gets a backup when the last one failed — otherwise the warning would stay although the folder is fixed — costs one extra backup.
- Task 14: minor (for the final review to weigh): a passcode change alone does not lead to a quit backup; no test for a failed keys-file write in the passcode change; a fixed 500 ms wait in settings.spec.ts; two quick edits of the idle minutes can leave the field showing the unsaved one.
- Milestone 1's foundation starts from c1ac18a in another thread. Tell it what the final review changes.
Task 15: complete (commits a4805aa..572d1a9, reviewed inside the final whole-branch review)
Final review (544291d..572d1a9): merge with fixes. Critical: none. Fix wave brief: final-fix-brief.md, BASE 572d1a9.
Ruling: restoring while unlocked first makes an ordinary backup, and stops if it cannot — the newest work was otherwise only in a hidden folder — cost if wrong: one extra backup per restore.
Ruling: a second copy of the keys file is added now, before real data — one damaged small file could lock her out for good — cost if wrong: one more small file to keep in step.
Ruling: replacing a lost recovery code is left to Milestone 1 — the spec is silent, and no real data exists yet — cost if wrong: until then a lost paper code cannot be replaced.
Ruling: splitting src/main/index.ts (backup timing, and lock-before-quit with the save-status flags) is the first task of Milestone 1, not done here — no behaviour change, and it would collide with work already started — cost if wrong: a little more merging.
minor (deferred): Settings lists only the current backup folder; an older folder needs the setting changed first.
minor (deferred): deleting a task has no undo.
minor (deferred): reopening the app during a slow quit (up to 15 seconds) shows nothing.
minor (deferred): text typed but not submitted is lost at auto-lock; decide before the longer notes of Milestone 2.
minor (deferred): pre-restore folders are never cleaned up.
Final review: fix wave complete (commits 259a928..61bcbd2), scoped re-review clean: all findings addressed, no new Critical or Important.
CI: green on GitHub's Mac at 572d1a9: https://github.com/hjzaradich/teachers-helper/actions/runs/53189259467
Ruling: a readable first keys file always wins over its copy, even if altered bytes make it refuse the right passcode — trying the copy could let an old passcode back in; the recovery code still works — cost if wrong: a confusing message in a very rare case.
Ruling: a backup folder that can be read but not written blocks a restore from Settings — newest work is never replaced without a backup; the locked and first-run screens can still restore from it — cost if wrong: an extra step in a rare case.
minor (deferred): in rare timing a change made during the backup before a restore is only in the app's own folder, not in the Settings list; the second backup after the lock has no failure test, and unlocking by hand during it shows no message.
minor (deferred to the first milestone with attachments): the 15 second limit on the backup before a restore may be too short.
