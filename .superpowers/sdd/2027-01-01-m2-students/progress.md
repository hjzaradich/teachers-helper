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

