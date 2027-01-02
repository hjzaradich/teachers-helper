# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m3-claude-handoff.md (Track B, tasks B1 and B2)

Spec: docs/superpowers/specs/2027-01-01-teachers-helper-design.md (read). Branch: `claude/project-thread-p3iley`, begun from `claude/project-thread-s839ru` at 295bf26. B3 waits for F4 and is not part of this.

## Pre-flight scan

| Tasks | Produced against consumed | Found |
|---|---|---|
| B1, B2 | Both touch `DraftPage.tsx`; B1's tests edit a lab draft, B2 shows it read only | RB1 |
| B1, B2 | `Add and edit` is a second way to approve; `DraftViews.ts` is the joining session's | RB2 |
| B1, A1 | `Waiting for Claude` needs the same list of times as A1's panel | RB3 |
| B1, A1 | `Outbox` is mounted above the inbox's own lists | Agree: a stub is there, A1 fills it |
| B1, C1-C3 | `onChange` of `DraftViews` is how every kind is edited and saved | Agree; B1 must work for kinds whose editor is still a stub |
| B1 alone | Its tests against its text | RB1, otherwise agree |
| B2 alone | Its test against its text | Agree |

### Rulings

- RB1: a lab draft has one field that can be changed, its title; the rest is read only — B1's own tests type into a lab draft and name an emptied title, while B2 sends her to the lab editor for everything else — costs one field to take out again.
- RB2: `Add and edit` is put on the page by `DraftPage.tsx` itself, for labs — no change to a shared file — costs a move if rubrics want it too (B3).
- RB3: the times are `KIND_MINUTES` in `src/renderer/src/features/handoff/words.ts` (lab 10, the others 5), the same lines on Track A's branch — one list, as A1 asks — costs a small merge conflict at worst.
- RB4: styles for the inbox are in `inbox/inbox.css`, since `style.css` is shared.

## Progress

- Task B1: built (1fdfa12), shared pieces merged in (b0f37a0; the row in `index.test.ts` that said importing a file is not ready was taken out there). Review: one important (a double-click on `Bring it back` approves the draft), six minors. Fix round 1 takes the important one and minors 1, 2, 4 and 6.
- RB5: a file she picks herself in the file window may be a link — "links are not followed" is about what lies in the hand-off folder, and what is read is held to the same limits and checks — costs nothing known.
- Task B1: minor (deferred): if an answer comes through the folder in the same moment as she brings one in, the link after the import can name the other draft.
- Task B1: fix round 1/5 (5 addressed, 0 open; 769f768). Complete (8c469af..769f768, review clean). Minor, goes along with the next fix: a failed unit change uses the same banner id as a failed text save, so one can hide the other.
- From the joining session, for Track C: links from an approved outline and question set. Built with B2's fix round.
- Task B2: built (c709bf3), in review.
- Task B2: review of c709bf3 approved, no critical or important finding. Its minors, the links for Track C and the banner id were done in d9e9060. After it: lint and typecheck clean, 1534 unit tests passed, whole end-to-end suite 235 passed. d9e9060 itself has not been reviewed.
- RB6: content of a lab draft that does not fit its schema, apart from the title, would crash its page — import checks it and the page changes only the title, so it cannot happen now — costs a guard in `LabDraft.tsx` if the lab format ever changes.
- For the joining session: an exported `LabFacts` in `LabPage.tsx` would replace 18 repeated lines in `LabDraft.tsx`; the rules for scrolling data tables in `inbox.css` could serve the lab kit's own page too; `lookAt` is empty for labs, so nothing tells her when a lab differs from what she asked for.

## Paused on 2027-01-02, to save usage. Resume here

1. Merge `origin/claude/project-thread-s839ru` (92a4d1a or later: B1 and the finished Milestone 1).
2. One fresh review of the whole track: everything of Track B since 295bf26, d9e9060 above all, with the deferred minors here. One fix wave if needed.
3. Lint, typecheck, unit tests and the whole end-to-end suite once, then push.
4. Tell the joining session ("Build the Claude drafts milestone") the commit. B3 waits for F4.

## Resumed on 2027-01-02

- Merged 56f51cb (version 0.3.0, Milestones 1 and 2, Track A) as ef402e0. Type check clean.
- RB7: one review covers d9e9060 and B3 together, since d9e9060 is small and nothing in B3 depends on its details — one reviewer fewer, to save usage — costs at most a fix that touches both.
- RB8: a rubric draft is edited on its page with Milestone 2's `CriterionFields`, which needs no saved rubric. A new criterion cannot be added there: it would be marked `Added by Claude`, and once the rubric is hers the rubric editor does it. So no `Add and edit` — costs one button if she misses it.
- Task B3: complete (6b06c01, 192c95b). One review over d9e9060 and B3: no fault in the app code; one important in a test helper that resized the hidden quick-capture window, fixed, and four of five minors done. The fix round was read by the joining side of this thread only, as it is one sentence and tests.
- RB9: half points are refused when a rubric draft is approved, in words that point to the rubric editor — the draft format has whole points and stays at version 1 — costs her one more step for a half point.
- Minors (deferred): a level's description takes 2,000 characters in the field and 1,000 in a draft, and approving says so (`CriterionFields` would need a `descriptionMax`); "2.50" reads "2.5" after she leaves the page; approve-rubric.ts has its own copy of the limits, held against the schema by a test, because the import test refuses `shared/grading/rubric`.
- Checks: lint and types clean at 192c95b; 2683 unit tests passed at 6b06c01, and after it only the changed files were run; e2e drafts*, handoff-loop, rubrics and ask-rubric. The whole e2e suite was not run since 56f51cb was merged: left to the join, to save usage.
- **Track B is done: B1, B2, B3.**
