# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m3-claude-handoff.md

Spec: docs/superpowers/specs/2027-01-01-teachers-helper-design.md (read). This file covers Track C: outlines, questions and slides (C1-C3).
Branch: `claude/project-thread-7hm1kg`, from `claude/project-thread-s839ru` at 295bf26.

## Pre-flight scan

| Tasks | Produced against consumed | Found |
|---|---|---|
| C1, C2 | `approve.ts`, `features/plans/index.ts`, `PlansPanel.tsx`, `style.css`, saving while she types | Run in order. C1 makes saving and the panel so that C2 uses them for question sets |
| C1, C3 | `approve.ts`; slides are asked for from a saved outline by a link | Agree |
| C2, C3 | `approve.ts` only | Agree |
| C1, N4 | `outlineDoc`, `startTimes`, `SEGMENT_WORDS` | Agree |
| C2, N4 | `questionsDoc` with and without answers | Agree |
| C3, N3, F2 | `buildSlides`, `addFile`, `takeBack` | Agree; a `.pptx` gets the kind `slides` by its name |
| C1-C3, B1 | `DraftPage` owns unit, saving and approving; the views only show and change content | Agree, but for PC1 and PC2 |
| C1 itself | `50 of 50 minutes` needs the length of the class, which an outline does not hold | PC1 |
| C2 itself | Places such as `hooks.2` against removing and moving | Agree: they move along |
| C3 itself | `Open` and `Show in Finder` need to know the file; the view does not get it | PC2 |
| C1, C2 themselves | Every text can be changed in place, but `save` takes only what fits | PC3 |

### Rulings

- PC1 Ruling: the class length comes from the request and is kept with the outline — guessing it from the minutes would hide the very fault it is to show — costs one column if wrong. Asked of the joining session.
- PC2 Ruling: the view of a draft also gets its unit and what it became — costs nothing if wrong. Asked of the joining session.
- PC3 Ruling: an edit that does not fit yet is kept beside the last whole version, as unfinished lab edits are — a new, empty segment would otherwise stop all saving, and a lock would lose what she typed since — costs one more state on the page if wrong. Asked of the joining session.
- PC4 Ruling: places in `leftOut` count from 0, as positions in the draft's JSON do.

## Tasks

- Shared pieces for PC1 to PC3, agreed with the joining session: 1cbfd5a, made by this track's controller; reviewed with C1.
- PC5 Ruling: after C1, C2 and C3 are built at the same time, C3 in a worktree of its own — they share only `approve.ts` and `style.css` — costs a small merge.
- Task C1: built (b33bf6a). Review: two important (an open remove question can move to another day's part; a failed save on opening hides the unfinished state), four minor taken into round 1.
- Task C1: fix round 1/5 (first important and three minor addressed, deaf792; the second waits for `missing` in the contract, allowed by the joining session).
- Task C3: built on wip-c3 (1e83abf), merged. Review: approved, six minor; the layout of the picture, the retry when deleting and line breaks in a point are fixed next.
- Ruling: approving, moving, adding and removing days and parts are all in the editors, more than the plan names — an answer can have a day or slide too few — costs nothing if wrong.
- Task C3: minor (deferred): if a scan of the library takes over 2 seconds and she leaves the page and comes back, it can say for a moment that the file is no longer where the app put it. For J1: let the library say that it is still looking.
- Task C1: second important addressed (1668611, 82e1cc0, abd1aa6). Re-review next.
- Task C3: polish (b6f563b): a point with a line break stays one point; no false retry. Minor (deferred, for J1): the picture of a title slide with many points can show the title layout where the file has the ordinary one, and the other way round; the measuring in `slides/build.ts` would have to move to `src/shared`.
- Task C1: complete (b33bf6a, deaf792, 1668611, 82e1cc0, abd1aa6; fix round 1, clean). Minor (deferred): an unfinished edit that fits after a later version loosens a limit shows no notice until she edits again.
- Task C3: complete (1e83abf, b6f563b; approved). Open minor, to fix: in `LinesField`, editing one point turns a line break inside another point into a space; give each unchanged line its original text back.
- Task C2: built (e17da38), NOT reviewed yet. By its report lint, type check, 1,599 unit tests and 22 end-to-end tests pass. Its concerns: picking a choice on a question that was open replaces the written answer, with no undo (the brief to its builder said the answer must not be lost when choices are added); of two choices with the same text the first is marked after reopening. It also changed where `PlanRows` sets the focus.

## Paused on 2027-01-02 at 00:05 UTC; resumed 10:05 UTC. What was left then:

1. Merge `origin/claude/project-thread-s839ru` (92a4d1a or later): finished Milestone 1, and Track B's B1, where `DraftPage` has a real `onChange`.
2. Review C2 (diff 5e30e4a..e17da38), with the two concerns above, then its fix round, together with the open minor of C3.
3. End-to-end tests of editing drafts on `DraftPage`: untick a question, lock, tick again, approve; edit, move and remove slides, approve, and read the file. Key the editors by version if `DraftPage` can replace content from outside.
4. Whole-track review from 295bf26, one fix wave, full suite, merge again, push, and tell the joining thread. For J1: the two slide minors above (library still looking; layout of the title slide).

- Resumed 2027-01-02. `claude/project-thread-s839ru` (b570cfa) merged in: 2,778 unit tests, lint and type check pass. The test for kinds that are "not ready" is gone, since none is left. From here one builder and one reviewer, to save usage: the review of C2 is also the review of the whole track.
- Task C2 and the whole track reviewed: three important (picking a choice destroys a written answer; sticky day and slide headings cover `Approve` and `Discard`; the margin for a focused field is overruled by the lab editor's). No fault found where the editors meet `DraftPage`: a newer draft has an id of its own, so keying by version is not needed. All go into fix round 1 with two minors (choices that are the same; `LinesField` and line breaks) and the app tests of editing drafts.
- Ruling: a written answer comes back when the last choice goes, but not after she has left the page, and the page says so — keeping it for good would need a place in the format, which stays at version 1 — costs her a retyped answer in a rare case.
- For J1 (deferred): `handoff/approve.ts` checks the whole draft, so a question that is left out and lacks something still blocks approving, with a clear sentence; the rule for titles that already say `Day 1` is in both `documents.ts` and `OutlineEditor.tsx`.
- Task C2: complete (e17da38; fix round 1: 7fc739e, re-reviewed; its last point, fields behind the bottom bar when tabbing forward, fixed in 7dc1350, test seen failing first, as the reviewer asked). 2,781 unit tests passed at 7fc739e; lint, type check and the 16 `plans` app tests passed at 7dc1350, which changed only CSS and a test.
- `LinesField` and line breaks (C3's open minor): fixed in 7fc739e. Cutting a point and pasting it elsewhere still turns its line break into a space. Accepted.

## Track C is done. For the joining session (J1):

- The library can say that a file is no longer where the app put it while a scan of over 2 seconds still runs: let it say that it is still looking.
- The picture of a title slide with many points can differ in layout from the file: the measuring in `slides/build.ts` would have to move to `src/shared`, with `hasTitleLayout` used by both.
- `handoff/approve.ts` checks the whole draft, so a left-out question that lacks something blocks approving, with a clear sentence.
- The rule for titles that already say `Day 1` is in both `documents.ts` and `OutlineEditor.tsx`; its place is `src/shared/plans/words.ts`.
- `plans/style.css` allows 120px for `.handoff-bar`; it has to follow if the bar's height changes.
- `maxRetries` without `recursive` does nothing in `library/add-files.ts` either.
- The print and save windows, and slide files in Keynote, need a Mac.
