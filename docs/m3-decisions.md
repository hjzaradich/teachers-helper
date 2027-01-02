# Milestone 3: decisions and deferred items

Copied from the milestone's ledgers when it was finished on 2027-01-02. The ledgers themselves are in the git history of `.superpowers/sdd/2027-01-01-m3-claude-handoff/`. Each ruling says what was decided, why, and what it costs if wrong. The choices listed at the end of the milestone's plan count as rulings too. Rulings about the running of the work alone are left out.

## Shared start, joins and the end

### Rulings

- R3: the PowerPoint base is a base64 module and not a file — code in `src/main/handoff` reads no files, and it works the same in tests, in development and packaged — costs about 40 KB in the bundle.
- R5: `clear` also deletes `.DS_Store` in a batch folder — Finder makes it as soon as she looks in there, and it holds nothing of hers — else empty-looking folders pile up.
- R6: `clear` says `'away'` when the hand-off folder itself cannot be found, and the engine tries again at each unlock while it keeps the batch — an unplugged disk would otherwise keep her files for good — changes the plan's "counts as cleared".
- R7: an outline prints about two pages a day, one column, starting each day on a new page — one page cannot hold what Claude writes at a readable size — she may find it long.
- R8: between the last look and the delete in `clear`, a result replaced within one system call would be lost. Accepted.
- R17: on Track C's request, in one commit of theirs: `lesson_outline.class_minutes`; the job's `input` in `Approver.approve`, `Draft` and `DraftViewProps`; `unitId` and `becameId` in `DraftViewProps`; unfinished edits of a saved outline or question set go into Milestone 1's `draft` table and the last complete version stays for printing; `PlansPanel` with no unit on the library page.
- R18: a lab draft's title can be edited on its page, the rest is read only, and `Add and edit` leads to the lab editor (Track B).
- R20: a job's drafts go with the job in the database (`ON DELETE CASCADE`) — Milestone 2's rule for every reference; nothing deletes a job with a draft except "remove for good".
- R21: names in topics: a new or changed topic in the comment bank is refused if it holds any part of any student's name; one word in the wrong case is let through, no topic is ticked for her, and she sees the words before they go (A4) — refusing every such word would block "will" and "mark" — costs her a reworded topic now and then.
- R22: of what Track A asked: `handoff:getAsk` may return `{ ask, files: { materialId, name, complete }[] }`, built by Track A itself. `handoff:send` keeps taking ids only: the gap is milliseconds on a Mac with one person. `TeachingFiles.open` and the sentence on `Help Improve our AI models` wait for J1.
- R11: a replaced draft can be read, and leads to the newer one, but is not saved or decided — she may have it open when a newer one comes.
- R12: a batch is only deleted once it is cleared from the folder — otherwise her files would stay there for good — a batch whose folder never comes back keeps its rows.
- R14: each batch keeps the folder it was sent to, and answers are looked for there too.
- RA9: a file is refused when under 500 characters are left for it and it is longer — a scrap helps nobody.
- From the last review: a topic that was in the bank before a student with that name came is still offered for a tick. She is told not to tick one that names a student. Accepted with R21.

### Deferred and accepted

- The library can say for a moment that a slide file is missing while it is still scanning.
- A question that is left out and lacks something still blocks approving the set, with a sentence that says what is missing.
- The picture of a title slide with many points can differ in layout from the file.
- Two files of one name in a batch go as `name` and `name (2)`, which the page before sending does not show.
- A scan that takes the library over 30 seconds to read is refused. A PDF with a password goes as it is, and Claude cannot open it.
- A file that is swapped between the last check and the copy, or keeps its size and time, is not noticed.
- An old hand-off folder on a disk that hangs stops clearing until the app restarts. If two folders hold different answers to one batch, the one seen last counts.
- After restoring a backup that is older than a batch, the app does not know that batch, and its files stay in the folder. The data page says so.
- A title made of emoji only gives a file named `Slides.pptx`.
- For tidying: `LabFacts` could be shared by the lab page and the draft; the rule for titles that already say `Day 1` is in two places; `approve-rubric.ts` has its own copy of the limits, held by a test; `plans/style.css` counts on a bar of at most 120px.
- Not tried by a machine: PowerPoint and Keynote with the final slide files, printing, and a real answer to each kind of request from the finished app. The Mac checklist covers them.

## Asking

### Rulings

- RA3: what Claude gets is a page of its own at `/claude-drafts/ask/send` (`?job=` for one), through `AskScreen`, which has that route already — no change to a shared file — costs nothing.
- RA4: this track's styles are in `ask/ask.css`, named `ask-…`.
- RA5: no permission is opened for the clipboard. Copying uses what the browser allows on a click without one.
- RA6: what she typed in a form is kept in the window's memory, also through a lock, and is gone when the app quits — the plan asks for leaving and coming back only — costs a few retyped lines after a quit.
- RA7: the minutes are estimates: only the lab has been timed in the teacher's account.
- RA13: `handoff:topicLabels` takes `{ unitId }`, to put the unit's topics first. RA14: one changed or missing file holds back the whole batch, because she pressed `Send` for a page that is no longer true.

## The inbox, labs and rubrics

### Rulings

- RB1: a lab draft has one field that can be changed, its title; the rest is read only — B1's own tests type into a lab draft and name an emptied title, while B2 sends her to the lab editor for everything else — costs one field to take out again.
- RB2: `Add and edit` is put on the page by `DraftPage.tsx` itself, for labs — no change to a shared file — costs a move if rubrics want it too (B3).
- RB3: the times are `KIND_MINUTES` in `src/renderer/src/features/handoff/words.ts` (lab 10, the others 5), the same lines on Track A's branch — one list, as A1 asks — costs a small merge conflict at worst.
- RB4: styles for the inbox are in `inbox/inbox.css`, since `style.css` is shared.
- RB5: a file she picks herself in the file window may be a link — "links are not followed" is about what lies in the hand-off folder, and what is read is held to the same limits and checks — costs nothing known.
- RB6: content of a lab draft that does not fit its schema, apart from the title, would crash its page — import checks it and the page changes only the title, so it cannot happen now — costs a guard in `LabDraft.tsx` if the lab format ever changes.
- RB8: a rubric draft is edited on its page with Milestone 2's `CriterionFields`, which needs no saved rubric. A new criterion cannot be added there: it would be marked `Added by Claude`, and once the rubric is hers the rubric editor does it. So no `Add and edit` — costs one button if she misses it.
- RB9: half points are refused when a rubric draft is approved, in words that point to the rubric editor — the draft format has whole points and stays at version 1 — costs her one more step for a half point.

## Outlines, questions and slides

### Rulings

- PC1 Ruling: the class length comes from the request and is kept with the outline — guessing it from the minutes would hide the very fault it is to show — costs one column if wrong. Asked of the joining session.
- PC2 Ruling: the view of a draft also gets its unit and what it became — costs nothing if wrong. Asked of the joining session.
- PC3 Ruling: an edit that does not fit yet is kept beside the last whole version, as unfinished lab edits are — a new, empty segment would otherwise stop all saving, and a lock would lose what she typed since — costs one more state on the page if wrong. Asked of the joining session.
- PC4 Ruling: places in `leftOut` count from 0, as positions in the draft's JSON do.
- Ruling: approving, moving, adding and removing days and parts are all in the editors, more than the plan names — an answer can have a day or slide too few — costs nothing if wrong.
- Ruling: a written answer comes back when the last choice goes, but not after she has left the page, and the page says so — keeping it for good would need a place in the format, which stays at version 1 — costs her a retyped answer in a rare case.

## Seen once, cause not found

On 2027-01-02 two full-app tests failed once each on GitHub, in the same run (53304712867). Both passed in the runs before and after it. Neither could be repeated.

- Linux, `bridge.spec.ts`: adding a task was refused with "Something went wrong. Try again.", which stands for an error that the app did not expect. 500 tries in the app and 316,000 straight to the database went well. It could be a fault in the app.
- Mac, `samples.spec.ts`: an attached PDF did not show within five seconds. 80 tries on Linux went well. It could be a slow machine.

The app's log was lost both times. A failing test now prints it, so read it first if either comes back.
