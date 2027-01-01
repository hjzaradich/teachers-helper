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
