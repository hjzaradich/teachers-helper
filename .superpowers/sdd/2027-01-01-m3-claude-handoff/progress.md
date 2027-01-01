# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m3-claude-handoff.md

Spec: docs/superpowers/specs/2027-01-01-teachers-helper-design.md (read). This file covers the first wave (N1-N6), the foundation (F1-F4) and the joins (J1, J2). Tracks keep `progress-a.md`, `-b`, `-c`.
Branch until F4: `claude/project-thread-s839ru`. It joins `main` only after Milestone 1 has.

## Pre-flight scan

| Tasks | Produced against consumed | Found |
|---|---|---|
| N1, N2 | N2 hands over bytes, N1 reads them | Agree; the engine (F3) puts them together |
| N1, F3 | `readResult` leaves out `lookAt` | Agree: worked out when a draft is shown |
| N2, F3 | `attachmentNames` before the request is built; `clear(read)` | Agree |
| N3, C3 | `buildSlides(deck)` gives bytes, `addFile` writes them | Agree |
| N4, C1, C2 | Print documents and words for segment kinds | Agree |
| N5, Milestone 1 | `package.json`, workflow, `handoff.md`, `install.md` | R2 |
| N6, samples | Changed instructions change the snapshots | N6 refreshes them |
| F1, Milestone 2 F1 | Migration numbers, export tests, `before-lock.ts` | R1 |
| F4, Milestone 2 | Rubrics, comment bank, practice class | F4 waits for Milestone 2 on `main` |
| A1, B1 | The outbox slot above the inbox | Stub in F1, filled by A1 |
| B1, C1-C3 | `DraftViews` is the joining session's file | Stubs in F1; each track fills its own components |

Each task against itself: N1, N2 and N4 agree. N3 left open how the base file is loaded: R3.

### Rulings

- R1: version 4 is this milestone's, 3 is Milestone 2's — the migration runner allows a gap — costs a renumbering if Milestone 2 needs a second version.
- R2: N5 is built on this branch and joined after Milestone 1, so v0.2.0 is published with two files as now — the skill is already with the teacher — costs nothing.
- R3: the PowerPoint base is a base64 module and not a file — code in `src/main/handoff` reads no files, and it works the same in tests, in development and packaged — costs about 40 KB in the bundle.
- R4: N1 to N4 are built at the same time, each in a worktree of its own, because they are new files only and share none.

## Progress

- N1 to N4 written on `wip-n1` (7e52f40), `wip-n2` (059f5d6), `wip-n3` (190b3a4), `wip-n4` (c96c252), all from ca53323. In review.
- The project owner opened the trial slides in PowerPoint on Windows: no offer to repair.
- From the students milestone: migration 3 is theirs and 4 is ours; no `beforeLock`, but `useAutoSave({ value, save })` in `src/renderer/src/hooks/useAutoSave.ts`, returning `{ text, setText, error }`. Rubric templates are rows in rubric, criterion and level with `assignment_id` null and `draft` 1; `insertRubric` is in `features/people/seed.ts`.
- R5: `clear` also deletes `.DS_Store` in a batch folder — Finder makes it as soon as she looks in there, and it holds nothing of hers — else empty-looking folders pile up.
- Reviews, round 1: N1 one important (a fault in one job entry spoils the file), N2 two important (`requests` or `results` may be links; `clear` takes an error for an absence), N3 approved with three minors, N4 two important (9 pages for two days; a single choice shows the answer). All go back to their implementers.
- R6: `clear` says `'away'` when the hand-off folder itself cannot be found, and the engine tries again at each unlock while it keeps the batch — an unplugged disk would otherwise keep her files for good — changes the plan's "counts as cleared".
- R7: an outline prints about two pages a day, one column, starting each day on a new page — one page cannot hold what Claude writes at a readable size — she may find it long.
- R8: between the last look and the delete in `clear`, a result replaced within one system call would be lost. Accepted.
