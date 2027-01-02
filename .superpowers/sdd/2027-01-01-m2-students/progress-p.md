# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m2-students.md, track P (people)

Branch `claude/project-thread-fiut3y`, from the joining branch at 3e3ff81 and `main` at d99e557. Track review base: the merge commit at the start of this branch.

## Pre-flight

| Tasks | What one makes and the other needs | Found |
|---|---|---|
| P1, P2 | `classes.ts`, `classes:get` with seats | agree; P2 adds `setGrid` and `setSeat` there |
| P1, P3 | roster leads to the student page; `students:get`, `students:update` | no task names a place for `students:delete`: see rulings |
| P2, P3 | P2 opens `NoteForm`, which P3 builds | order is wrong: P3 runs before P2 |
| P3, P4 | `notes.ts`, `NoteForm` | agree |
| P1, P5 | school confirmation in `app_value`; unfinished roster in `draft` | P5 must delete that draft |
| P3, P5 | `note_draft`, tasks about a student | go with the student by cascade |
| P3, S1 | `SamplesPanel` slot on the student page | the slot stays as it is |
| P3, Q2 | `addNote`, `addContact` | signatures as in the plan |

| Task | Agrees with itself |
|---|---|
| P1 | not quite: "add back" has no channel. See rulings |
| P2 | yes, given `NoteForm` |
| P3 | not quite: Undo of a deletion has no channel. See rulings |
| P4 | yes |
| P5 | yes |

- Ruling: the order is P1, P3, P2, P4, P5 — P2's end-to-end test writes a note through P3's form — costs nothing if wrong.
- Ruling: a typed name equal to that of a student she already has asks whether it is the same student — otherwise one student would be split in two — costs one more question.
- Ruling: the class page lists those who left, with `Add back` — "one who comes back" needs a way — costs a little space.
- Ruling: `Delete student` is on the student page, with a question, and takes the files of work samples too — the channel exists and the plan names no place — costs a button to move.
- Ruling: deleting a class deletes students with no enrolment anywhere else, those who left this class included, and the question counts them — nobody is left unreachable — costs old notes of a student who left, after a warning.
- Requested of the joining thread, 2027-01-02: `RosterEntry.studentId`, `former`, `notes:undoDelete`, `contacts:undoDelete` in `contract/people.ts`.
- The joining thread added those four at e483b84, and allowed track P to add `classes:getDraft`, `classes:setDraft` and two e2e corrections itself. It also handles a practice class with the name of one of hers.
- Task P1: first version 05ccf4b. Review: one Important (practice assignments left behind by Delete class), eight minor.
- Task P1: minor (deferred): the question before deleting a class repeats the main process's rule in the screen, with one `classes:get` per class.
- Task P1: minor (deferred): with two identical pasted lines, removing the first gives the other its correction or answer; she can see it.
- For P5: unfinished rosters in `draft` hold names and must go. Undo of a deleted note is held in memory: it goes at a lock and with its student (P3).
- Task P1: fix round 1/5 (one Important, six minors and the draft gap addressed; 3649d03, 61b0fb7), re-review approved. Task P1: complete
- Task P1: new minors, to be fixed with P3's round: `practice:remove` leaves roster drafts of practice classes; a discard that fails leaves later typing unkept without a word; closing a restored form leaves focus on nothing.
- Task P3: first version 4ce60be.
- For the joining thread: `AboutLink` in `features/today/TaskRow.tsx` sends a task about a student to a lab page.
- Task P3: review: two Important (details, task, tag and contact forms lose typing at a lock), seven minor. Asked the joining thread for `people:getDraft` and `people:setDraft`; the fix round waits for its answer, and P2 is built meanwhile.
- The joining thread allowed `people:getDraft`, `people:setDraft` (fields limited in size) and the `AboutLink` fix, each as a commit of its own. P5 clears these drafts too, also those with no student.
- Task P2: first version 26cd749. Delete on a seated student sends them to the list: kept, as the keyboard form of dragging there.
- Task P3: fix round 1/5 (two Important, minors and three P1 leftovers; 82fd119, b52b70b and the commit after them), in re-review.
- Task P2: review: one Important (a drop on the open note panel moves the noted student), eight minor; all go into fix round 1, with the two rename forms of the class page that lose typing at a lock.
- For P5: `dropFormDrafts` in form-drafts.ts and `dropRosterDrafts` in classes.ts.
- Task P2: fix round 1/5 (one Important, eight minor, rename forms; 1f137ea), in re-review.
- Task P3: re-review of round 1: both Important addressed; one new Important (Cancel in the note editor loses an edit without asking). Round 2 running.
- Ruling: a form that saves as typed also has `Cancel`, which puts back what was there when it opened — a pause can otherwise leave half a name for good — costs one more button.
- Task P2: re-review approved. Task P2: complete. Minors to fix with P4: Fill after a shrink uses the old grid size; a queued step wipes the error before it; a name form that cannot load has no way to close. Deferred: dragging near the edge does not scroll the chart.
- Task P3: fix round 2/5 (one new Important and three minor; shared `AsTypedForm.tsx`), in re-review.
- Seen once: `library-folder.test.ts` gave an unhandled rejection on a timing limit when the whole suite ran beside lint and type check; clean on its own. Told the joining thread at hand-over.
- Task P3: re-review of round 2 approved. Task P3: complete. Minors to fix with P5: an error of Done stays while she types a good name; Keep typing puts the focus on Cancel. Deferred: a refused `Discard changes` when the old name has been taken meanwhile.
- Task P4: first version 2bed0b3, in review.
- Ruling: `Who haven't I noticed?` starts closed on the class page — the roster is right above it and would be listed twice — costs her one click.
- From the joining thread: the timeline uses `isScoreFinal` from `final.ts`, and lists a score whose class was deleted (`classId` null, not final).
- Merged grading from the joining branch (5c1f272).
- Task P4: review approved, eight minor. Task P4: complete. To fix with P5: size changes that undo each other, a note form that vanishes from the unnoticed list, old results under a failed search, "to" before "from", preferred names in the search. Deferred: the speed of the search is tested loosely (67 to 92 ms measured); new students head the unnoticed list, as the plan says; the list does not move on at midnight by itself.
- Task P5: first version 224a07f, 4b676c3, 707525c, in review.
- Ruling: after Delete all student data, empty practice classes and practice assignments stay until `Remove the practice class` — what stays is classes without students — costs one more press.
- Ruling: with the box ticked a new backup is made before the old ones go, as for new keys — she is never without one — costs a second try when the folder is not there.
- Task P5: review: one Important (backup replacement written twice), five minor. Fix round 1/5: shared 65c5eaa (context), b570d0b (`src/main/vault/renew-backups.ts`), 9a875ba (channel `students:deletionLeft`); own 55d23bd, a0ebeed; P4 leftovers cbbee1f. Re-review runs with the whole-track review.
- Shared files changed by this track, each allowed by the joining thread and in a commit of its own: `contract/people.ts` (classes and people drafts, classId null, deletionLeft), `features/today/TaskRow.tsx`, `features/context.ts` and `index.ts`, `ipc/handlers/vault.ts`, `vault/renew-backups.ts`, two e2e specs.
- Ruling: after a deletion cut short, an `app_value` note makes the next start say that old backups may still hold student data — the window is gone by then — it can also show when the rest did finish, or after restoring that backup; pressing again clears it.
- Task P5: re-review: earlier findings and P4 leftovers addressed; one new Important (the note of a deletion cut short asks her to delete all students again, also those added since).
- Ruling: a deletion cut short is finished by its own action, `Finish deleting`, which removes old copies and backups and no rows; `Leave them` takes the note away. It replaces "pressing again clears it" — following the banner must never delete students added since — costs two small channels in `contract/people.ts`.
- Whole-track review: no Critical, four Important (focus lost after Keep typing, editing a contact loses text, Undo takes the focus after a save, two students of one name look alike), five minor. One fix wave for all.
- Whole-track review, can wait: the delete question repeats the main rule; identical pasted lines; no scrolling when dragging near the edge; a refused Discard changes; the loose speed test; midnight in the unnoticed list; `backup.ts` still logs whole errors in three places (joining thread).
- Fix wave (3b8788d contract, 218cde2, 2d5ffb0, 326556b): all findings of the whole-track review addressed in the re-review, which found one new Important: Finish deleting also removed backups made since. Fixed in 8a198b0; its check found that a backup made while the deletion could not be saved counted as new. Fixed in e629672, read by the managing session and not by a fresh reviewer. Task P5: complete. Track P: complete.
- Ruling: Finish deleting removes only backups from before the deletion was saved; when the dates cannot be trusted it keeps them and says so — a backup lost is worse than one she must delete by hand — costs her a manual step in a rare case.
- Checks: 1843 unit tests, lint and type check at e629672. The whole end-to-end suite ran at 2d5ffb0 (283 passed, 1 failed by a fault in a new test, fixed and passing since); after that only the affected files: student-data at e629672, notes and backup-restore at 8a198b0.
- minor (deferred), besides those above: `tasks:add` does not drop its draft in one step (Today's file); the questions of deleting a tag, a class and a student do not all give the focus back; Undo of a new contact does not refill the form; a backup finished in the instant Finish lists the folder goes too; a clock that was behind at the deletion makes old backups look newer.
- For S: write a sample's file and its row one sample at a time, so that Finish deleting cannot take the file for a stray.
