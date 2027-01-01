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
