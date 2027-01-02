# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m2-students.md, track Q (quick capture and class view)

Branch `claude/project-thread-uchd3n`, from `m2-students` at 9be20f6 (the track's review base). Implementers run one at a time, and only the track's own end-to-end files run here: the joining thread runs the whole suite at the join.

## Pre-flight

| Tasks | What one makes and the other needs | Found |
|---|---|---|
| N2, Q1 | `readCapture`, `CaptureStudent` | agree; it needs to say who is made up, for the practice line |
| P3, Q1 | `addNote`, `addContact` | joined already: used at once |
| Q1, Q2 | `capture-window.ts` is a stub until Q2, `capture:close`, the page of the box | Q1 works in the stub window; Q2 owns showing, hiding and clearing |
| Q2, Q4 | the shortcut does nothing in class view | `newNote` in `index.ts` already sees to it; Q4 tests it |
| Q3, Q4 | `classView:*`, the pairs, the roles | both write `features/class-view/index.ts`, in order |
| Q2, other tests | a hidden window from the start | tests that count windows or take the first one meet it: shared files |
| Q4, M1 | reminders, where unlocking leads | shared files: requested |

| Task | Agrees with itself |
|---|---|
| Q1 | yes, but undo must live somewhere: in memory, gone at a lock |
| Q2 | no place in the contract to say that the saved shortcut could not be taken: requested. "After a lock the box is empty" against "nothing is lost to a lock": see rulings |
| Q3 | no route for `Group settings`: requested |
| Q4 | "names and nothing else" against the practice line: see rulings. Where the timer lives through a lock: see rulings |

## Rulings

- Ruling: a line half typed in the capture box is lost at a lock — Q2 names that outcome and its test, and Review Focus 2 asks for keeping only in P3 and G3 — costs one line of typing. A click elsewhere keeps it.
- Ruling: class view of a practice class shows the practice line, once — the constraint says everything shown about made-up students carries it, and it says nothing about a student — costs a line on the projector.
- Ruling: the end of a running timer is kept in the window outside the screen, and its moment in the main process — it must survive a lock by sleep without a new channel — costs nothing if wrong.
- Ruling: a student in several classes is one student in the box, with the class names joined — the note is about the student — costs a longer line.
- Ruling: `keep_apart`, `picked` and `group_member` leave out students who are not enrolled now (from F1).
- The joining thread allowed, each as a commit of its own on this branch: contract additions, `App.tsx` and `ClassPage.tsx` (small, track S edits them too), `reminders.ts`, `index.ts`, `tray.ts`, one helper in `e2e/fixtures.ts`. Its conditions: after an unlock Today and banners never flash in class view; every reminder shows the locked line there; the hidden window is made after the main window shows, and never holds up a quit, a lock or an update of the data file.

## Tasks

- Task Q1: first version, see `git log`; in review.
- Ruling: Undo puts the line back in the field and the box stays open; an undo is used up by any try; a line too long for a topic or a title is cut there and kept whole in the outcome or the notes — costs nothing if wrong.
- Ruling: a task saved from a line that names one student is linked to that student (`studentId` in `capture:save`) — deleting the student must take it along — costs a small contract change.
- Task Q1: 93c6036 reviewed: two Important (a pick outlives its line, a task is not linked to its student), four minor. All go into fix round 1/5.
- Ruling: when more than three students fit, the box says so — a missing name must not read as "not in my class" — costs a line of text.
- Task Q1: fix round 1/5 (all addressed by the implementer; b58acc3 contract, a1b5167), in re-review beside Q2.
- Task Q1: re-review: five of six addressed; Enter and a quick Escape can still hide whose note it was. Goes into Q2's fix round (round 2/5 of Q1).
- Task Q2: first version 8b69ca4..f138734, in review. Shared files, each in its own commit: `contract/capture.ts`, `tray.ts`, `index.ts`, `e2e/fixtures.ts` (`mainWindow` and a shield against focus stolen by other test runs), eleven e2e specs.
- Ruling: pressing the shortcut again keeps the line, only Escape clears it. ⌃ with the usual command letters is refused as a shortcut — costs a few combinations.
- Ruling: the capture window fits its height to what it holds, through a small channel `capture:fit` — 420 high and nearly empty looks broken — costs a channel.
- Ruling: `shortcut` leaves `settingsPatchSchema` (`src/main/settings.ts`, shared): only `capture:setShortcut` may change it, which checks it.
- Merged `m2-students` at f20b847 (in-memory session); `capture-window.ts` joined by hand.
- Task Q2: review: one Important (Electron's `hide` event on a Mac does not mean hidden: the box could stay up), six minor. Fix round 1/5.
- For J1: `features/library/index.ts` rescans the library whenever any window gets the focus, the capture box included; limit it to the main window.
- For J2's Mac checklist: whether macOS reports a shortcut another app holds (second app with ⌃⌥N); a click in another app hides the box; over a full-screen app with the focus going back; the Dock icon stays; recording with ⌥ and ⌘; ⌥1 and ⌥T in the box; dictating over a line.
- Task Q2: fix round 1/5 (one Important, minors, `capture:fit`, `settings.ts`, and Q1's last finding; afcb8b3..ee0b968), in re-review beside Q3.
- For the joining thread: `shortcut` may also leave the type of `settings:update` in `ipc-contract.ts`, and `capture:fit` may join the list in `ipc-contract.test.ts`.
- Task Q2: re-review approved, and Q1's last finding with it. Task Q1: complete (c373c7e..ee0b968). Task Q2: complete (02c7b56..ee0b968).
- Task Q3: first version fe58be5..829be0c, in review beside Q4. Shared files, each in its own commit: `contract/class-view.ts` (`practice`), `App.tsx` (route), `ClassPage.tsx` (link).
- Ruling: when a pair cannot be kept apart with the sizes she chose, no groups are shown and the last grouping stays — groups with that pair in them would be on the projector before she could see it — costs a second try with other sizes.
- Task Q3: review approved, four minor, which go into Q4's fix round: an old grouping that breaks a pair added since must not be shown; a refused `enter` must not leave the projector unguarded; a key list per channel in the test. Task Q3: complete (6094708..829be0c).
- Task Q4: first version 2103056..27a9d14, in review. Shared files, each in its own commit: `contract/class-view.ts`, `reminders.ts`, `index.ts`, `App.tsx`.
- Ruling: `Seats` starts as the room sees it, front of the room at the top, which is "from the back"; "from the front" turns it around for her, standing at the front — the other way round is wrong for whoever reads the wall — costs a label.
- Ruling: the unlock screen in class view still shows the notes about a restore or new keys — they say which passcode works and name nobody — costs a line on the projector in a rare case.
- Ruling: whoever is unticked as absent is not picked by `Pick a name` either — costs nothing if wrong.
- Task Q4: review: three Important (a failed `enter` opens Today on the projector, the timer's end is late and silent when the window is covered, no error boundary), three minor. Fix round 1/5, with Q3's minors and the Seats labels.
- Ruling: a class that is really gone also waits for her click before Today is drawn — the projector may be on — costs a click in a rare case.
- For J2's Mac checklist, class view: another app over the running timer and its sound at the end; closing the window while it goes full screen; leaving after she left full screen herself; the display staying awake.
- Merged `m2-students` with track S.
- Task Q4: fix round 1/5 (three Important, minors, Q3's minors; 17d7c65..68cf3a8), in re-review beside the whole-track review. More shared files, each in its own commit: `ipc-contract.ts` (the event that a timer has ended), `vault.ts` (listener limit 50), `Banners.tsx`. The joining thread allowed the banners on two conditions: a kept one stays hidden on the lock screen and in class view, and none names a student; a test shows it.
- For the joining thread: the log shows `Refused today:get: locked` about once a test, older than this track.
- Task Q4: re-review approved, one minor (the screen for trouble takes dropped links). Task Q4: complete (8c13e12..68cf3a8).
- Whole-track review (ef6da9e..96fe9c3): no Critical, two Important (the banners of grading and samples about lost work still go at a lock in class view; the question of Delete all does not say that unlinked tasks stay), seven minor. One fix wave.
- Ruling: a refused lock in class view is said only after she leaves, as the spec has it for save warnings; the app tries again by itself when idle — costs a surprise in a rare failure.
- Ruling: ⌥T on a word that is also a name ("will call home") links the task to that student; the box says so, and Undo is there — costs a task that goes with the student if she misses it.
- minor (deferred): Enter on a second line within the milliseconds of saving the first does nothing; the line stays.
- For J1, tidying: the CSS for "read out, not shown" exists three times; `UnlockForm` of the capture box repeats some of `screens/Unlock.tsx`.
- For J2's Mac checklist: the shortcut after ⌘H and after Hide Others from another app.
- Fix wave (ebd4cbc, f13f54c, 3fdbb08, c361bc6, beda7b0, f75320b): all findings addressed in the re-review; its one minor (a kept grading banner held the score sheet in memory) and a shell test written for the stub are fixed in dcb6e67, by the managing session and not read by a fresh reviewer. Shared or other tracks' files in it: `grading/hidden-names.ts`, `samples/adding.ts`, `people/StudentDataPanel.tsx`, `tray.ts`, `e2e/{samples,student-data,students-shell}.spec.ts`. Track Q: complete.
- Checks at dcb6e67: lint, type check, students-shell. 2072 unit tests, and 12 other end-to-end files (among them capture, class-view, scoring, student-data, settings, library, backup-restore) passed with the same app code. Nine more (launch, shell, lockdown, printing, auto-lock, persistence, samples, seating, today) passed at f75320b. Nothing was tried on a Mac.
- minor (deferred): the samples banner `CUT_SHORT` kept through a lock in class view has no test of its own.
