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
