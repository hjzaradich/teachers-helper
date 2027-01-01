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

- RA1: the minutes per kind are in `ask/times.ts`, and Track B uses them from there — one list, as the plan asks — costs a move if the joining session wants it elsewhere.
- RA2: the steps after sending name `Bring in an answer`; the control itself is Track B's.
- RA3: what Claude gets is a page of its own at `/claude-drafts/ask/send` (`?job=` for one), through `AskScreen`, which has that route already — no change to a shared file — costs nothing.
- RA4: this track's styles are in `ask/ask.css`, named `ask-…`.
- RA5: no permission is opened for the clipboard. Copying uses what the browser allows on a click without one.
- RA6: what she typed in a form is kept in the window's memory, also through a lock, and is gone when the app quits — the plan asks for leaving and coming back only — costs a few retyped lines after a quit.
- RA7: only the lab, outline and rubric have been timed in the cloud, so the minutes are estimates: lab 10, outline 5, slides 5, questions 3, rubric 3.

## Progress

