# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m2-students.md, Track G (grading)

Branch `claude/project-thread-mu8xdx`, made from `claude/project-thread-0wl7bf` at 3e3ff81. The joining session is told when the track is done. Tasks run one after the other, one subagent at a time, and the full end-to-end suite is left to the joining session: the project owner is watching usage.

## Pre-flight

| Pair | Names or rule they share | Result |
|---|---|---|
| G1, contract | Unfinished rubric edits, one rubric with its assignment | Channels missing; asked of the joining session |
| G2, contract | Accepting a starter comment as it is | Channel missing; asked of the joining session |
| G5, `printer.ts` | Save window for a CSV file | Helper asked of the joining session, as the plan says |
| G1, G3 | The copy on an assignment is edited "from the assignment", which G3 builds | G1 builds the page for any rubric id; G3 links to it |
| G3, P3 | `NoteForm`, the student's page | Both stubs until track P is joined |
| G3, G4 | `scores.ts`, the scoring screen | G4 extends; G3 keeps every write behind one check so that Final can lock them |
| G3, `App.tsx` | Every unlock lands on Today, yet scoring resumes at the same student | See ruling |

### Rulings

- Ruling: what the student's page shows of a score is tested in J1, when tracks P and G are together; G3 tests what is stored — P3 builds that page at the same time — costs a fix at the join if wrong.
- Ruling: after a lock, opening the same class's scoring again starts at the student and criterion she was at. The window remembers only their ids, until the app quits — the app opens on Today after every unlock — costs a few key presses after a quit.
- Ruling: the wording of an assignment's rubric can still be changed while a class is Final — no score changes, and a typing error on a slip must be mendable — costs a check if wrong.
- Ruling: a student who has left the class is not on the score sheet, so not in What came up, slips or the scores file either; the scores stay with the student — spec and plan say they are not needed for Final — costs a filter if wrong.

## Tasks
- Task G1: complete (commits 2bb5d26..7eb394f, review clean, no Critical; one Important was file ownership's doing)
- Task G1: Ruling: `useKeptEdit` stays a second copy until the joining session moves the general one to `hooks/` and lets labs use it — a track may not edit labs or hooks — costs about 100 doubled lines until then.
- Task G1: minor (carried to G3): a kept edit that changed only the structure is dropped without a word once scores exist; `useKeptEdit` should also send when focus leaves a field, because pressing Lock within 0.7 s loses the last letters; `assignments:delete` must drop the copy's kept edit; the scoring page links to `/grading/rubrics/<copy id>` and back.
- Task G1: minor (deferred): a clumsy line in `edits.test.ts`; `momentText` is there twice (labs, grading).
- Task G2: Ruling: a half-typed bank entry is lost at a lock — the plan keeps unsaved text for forms that take more than a minute, and a phrase is a line or two; comments on students do save as typed — costs her a sentence now and then.
- Task G2: Ruling: saving a comment of her own to the bank also gives that comment the kind and topic she picked, so a wrong idea counts in What came up; its text does not change — otherwise she names a misconception and the count ignores it — costs a small edit if wrong.
- Task G2: minor (deferred): a surname alone, or a name typed in the wrong case, is neither taken out nor refused when a comment goes to the bank, because many surnames and first names are ordinary words.
- From track P: an assignment whose only class was deleted is still listed, with no classes and `Its class was deleted.`, so that she can delete it or give it to another class. Goes into G3.
- Task G2: fix round 1/5 (5 addressed, 0 open; commit bc3c597, diff read by the managing session). Task G2: complete (commits 445a75b..bc3c597)
- Task G3: fix round 1/5 (6 addressed, 0 open; commit 376bc19, diff read by the managing session). Task G3: complete (commits c0f65ad..376bc19)
- Task G3: Ruling: choosing a level for a student marked missing or excused takes the mark away — she is plainly scoring, and the levels underneath are kept either way — costs an extra M if it was a slip.
- Task G3: minor (deferred): the question before deleting an assignment does not say how many scores go with it, because the list does not know of part-scored students.
- Task G4: Ruling: a score row belongs to the assignment, so a student who is in two of its classes is locked as soon as one of the two is Final — else a final score could change — costs a reopen in a rare case.
- Task G4: Ruling: while names are hidden, comments show `{name}` and can be edited; one that names a classmate is not shown until names are back; notes (N) are off, because a note belongs to a named student — costs a key press to show names.
- Task G4: Ruling: a class with no students cannot be made Final; an assignment that is Final can still be renamed or deleted, and a comment from it can be saved to the bank — none of these changes a score.
- Task G4: Ruling: with names hidden, a comment that names someone no longer in the class, or a first name in lower case, still shows — catching these would also hide words such as grace and will — costs a name seen in a rare case.
- Task G4: Ruling: a note can still be written while a class is Final, because it is not part of the score.
- Task G4: minor (deferred): for J1 or P3: the note area closes when she moves to another row; NoteForm must keep the half-typed note (its draft does) and no banner of it may show a name while names are hidden.
- Task G4: minor (deferred): a missing row below the last one that is not marked is reached by mouse or from below only; the sentence about a last name also shows for a middle name; no test for an edit that grows past the limit.
- Task G4: fix round 1/5 (7 addressed, 0 open; commit bd35d72, diff read by the managing session). Task G4: complete (commits d2c3305..bd35d72)
- Task G5: complete (commits 2b044c3..7695651, review clean, no Critical or Important)
- Task G5: Ruling: with names hidden, What came up lists codes in the shuffled order of scoring, not in class order — class order would tell who is who — costs nothing.
- Task G5: Ruling: a student who joins a Final class with a complete score from the assignment's other class counts as scored on its slips and in its file — the score is complete, and only a move between two classes of one assignment leads here — costs a slip printed a little early.
- Final review of the track: ready after fixes, two Important (held keys; two students of one name). One fix wave.
- Ruling: where two students on a sheet have the same name, the code follows it on the screens and the slips — a number would not say who it is — costs a wording change.
- Ruling: in the scores file a criterion whose weight is not 1 says so in its heading, because the points shown are the level's own.
- Minor (deferred): a second page of one very long slip carries no name; level texts print without their line breaks; scores left from a deleted class still lock the wording-only rule; masking comments with names hidden is redone at every drawing (about 35 ms with 30 comments), to be remembered between drawings later.
- For J1: `e2e/students-shell.spec.ts` line 83 needs `exact: true`. P3 and S3 need one shared answer to "is this student's score final?" for a student who left, moved, or whose class was deleted; the track checks only classes the student is in now.
- Fix wave after the final review: 4 addressed, 0 open (commit d3cc9a2, diff read by the managing session).
- Minor (deferred): a topic with a word that is also a student's last name, such as `Brown algae`, is refused when a comment goes to the bank; What came up shows no reason if the class itself cannot be read.
- TRACK G COMPLETE, ready to join: 1685 unit tests, lint, type check, and the track's four end-to-end files pass. The whole end-to-end suite is left to the join. `students-shell.spec.ts` needs its one-word change there.
