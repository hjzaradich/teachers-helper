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

