# SDD ledger, Track A (asking) — plan: docs/superpowers/plans/2027-01-01-m3-claude-handoff.md

Spec: docs/superpowers/specs/2027-01-01-teachers-helper-design.md. Tasks A1 to A3. A4 waits for F4.
Branch: `claude/project-thread-j8gchd`, from `claude/project-thread-s839ru` (295bf26). The thread of the foundation joins it.

## Pre-flight scan

| Tasks | Produced against consumed | Found |
|---|---|---|
| A1, A2, A3 | `BUILDERS` in `ask.ts`, the form frame and what it keeps | A1 makes the frame, the others use it |
| A2, A3 | Share `ask.ts` and `AskScreen.tsx` only | Agree; built in order |
| A1, B1 | The times per kind; the outbox slot; `Bring in an answer` | RA1, RA2 |
| A3, C1 | `outlines:list`, `outlines:get` | Exist already; the test puts an outline in by approving nothing, straight into the store |
| A1, foundation | No route for the page of what Claude gets; `style.css` and `words.ts` are not this track's | RA3, RA4 |
| A1 alone | `Copy` against the app's refusal of every permission | RA5 |
| A2 alone | 100,000 characters in all, 20,000 a file, at most 20 files | Agree with the input schema |
| A3 alone | A day beyond the outline is refused by the schema, without words for her | The builder says it in a sentence |

### Rulings

- RA1: the minutes per kind are `KIND_MINUTES` in `features/handoff/words.ts`, written by Track B; this branch has the same lines — one list, as the plan asks — costs nothing when joined.
- RA2: the steps after sending name `Bring in an answer`; the control itself is Track B's.
- RA3: what Claude gets is a page of its own at `/claude-drafts/ask/send` (`?job=` for one), through `AskScreen`, which has that route already — no change to a shared file — costs nothing.
- RA4: this track's styles are in `ask/ask.css`, named `ask-…`.
- RA5: no permission is opened for the clipboard. Copying uses what the browser allows on a click without one.
- RA6: what she typed in a form is kept in the window's memory, also through a lock, and is gone when the app quits — the plan asks for leaving and coming back only — costs a few retyped lines after a quit.
- RA7: the minutes are estimates: only the lab has been timed in the teacher's account.

## Progress

- Task A1: built (3004b55..fba57b6), in review. What later tasks use: `ask/forms.ts`, `useAskForm`, `AskForm`, `AskField`.
- Task A1: reviewed, approved, no important finding. Ruling RA8: five of its minors are fixed before A2 all the same, since A2 and A3 build on the frame.
- For the joining session: `handoff:send` takes ids only, so a change within the milliseconds after the last look is not seen; a fingerprint in the contract would close it. `TeachingFiles` could have an `open(materialId)`, which would make `ask-open.ts` nearly empty. The sentence about `Help Improve our AI models` belongs to no task's screen yet.
- Task A1: fix round 1/5 built (fba57b6..eb01bad); scoped re-review runs beside A2.
- Task A1: complete (3004b55..eb01bad; fix round 1, clean). Minors (deferred to A3 or the last review): moving to another unit during an add says "typed since" although nothing was; a unit name she changed is put back when she comes from an outline of the same unit; the guard against a double click has no test with a real double click.
- Task A2: built (49258da..2e205ba), in review.
- Task A2: review found one important gap (a refusal was lost when she had left the form) and minors. Fix round 1/5 built (2e205ba..30a0c76), lint, typecheck, 1603 unit tests and the ask, ask-outline, claude-shell and handoff-loop end-to-end files passed. Rulings: RA9 a file is refused when under 500 characters are left for it and it is longer — a scrap helps nobody; RA10 files that cannot be ticked stay natively disabled, as everywhere in the app.
- For the joining session: `handoff:getAsk` gives only ids of files, so a gone file reads `A file that you ticked before`, and the form cannot say which Word or PDF file was cut (the preview page does). Returning `{ ask, files: { materialId, name, complete }[] }` would close both.

- Picked up again on 2027-01-02. `claude/project-thread-s839ru` (e1518c3: Milestones 1 and 2, Tracks B and C so far) merged in, 58f00bd.
- Task A2: complete (49258da..30a0c76; fix round 1, re-reviewed). Two minors go along with A3: a text kept from before an earlier change of unit is still taken for typing, and a refusal stays when she comes from another unit.
- RA11: with the joining session's leave, A3 changes `handoff:getAsk` to `{ ask, files: { materialId, name, complete }[] }`.
- Task A3: built (fb53fb7..509ecd1), in review. Ruling RA12: its review also looks at how the track's three tasks fit together, instead of a separate review of the whole track — the owner asked to save usage, each task has had its own review, and the milestone has a whole-branch review at the end — costs a finding that comes later.
- Task A3: complete (fb53fb7..509ecd1, approved; small points 324b0e8, read through by the track's session). Full unit suite and the ask, ask-outline, ask-more, claude-shell and handoff-loop files passed at 509ecd1; after 324b0e8 lint, typecheck, the hand-off unit tests and the three ask files.
- Minors (deferred): a refusal that arrives after she opened the form from another unit shows on that unit's form, with the first unit's ticks gone; `Day n: title` is put together in two places (`SlidesForm.tsx`, `ask-preview.ts`) and could be one helper in `src/shared`.
- For the joining session, besides the points above: slides take `lesson_outline.content` as the last whole version, so unfinished edits must stay in `draft`; line 336 of the plan still has the old `getAsk`; `useQuery` has no way to ask nothing. The `handoff:getAsk` point above is done (RA11).

Tracks' tasks A1 to A3 are done. A4 waits until the joining session says to start, after F4.
- 2027-01-02: F4 done by the joining session; A4 started from b047891, merged in here.
- Task A4: built (4cd9395..7179d77), in review.
- Task A4: complete (4cd9395..46c061a). The review found one important gap (a file that goes as itself could change after she looked); fix round 1/5 closed it in `ask.ts` (`whyNotSent`), and the track's session read the fix through instead of a second reviewer, to save usage. Full unit suite (2659) and six end-to-end files passed at 7179d77; after the fix lint, typecheck, the hand-off unit tests (582) and the ask, ask-outline, ask-rubric and handoff-loop files.
- RA13: `handoff:topicLabels` takes `{ unitId }`, to put the unit's topics first. RA14: one changed or missing file holds back the whole batch, because she pressed `Send` for a page that is no longer true.
- Minors (deferred, for the joining session): two attachments with one name go as `name` and `name (2)`, which the page does not show (`nameFiles` in the engine); a file swapped between the check and the copy, or with the same size and time, is not noticed; a PDF with a password goes as the file itself, which Claude cannot open, and the page names a password as a possible reason; a scan that takes the library more than 30 seconds to read is refused, since `textOf` does not tell this case apart.

Track A is done: A1 to A4.
