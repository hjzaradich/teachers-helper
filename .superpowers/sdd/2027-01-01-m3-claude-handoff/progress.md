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

- R1 (numbers moved on 2027-01-01 when Milestone 1 took 3): version 5 is this milestone's, 4 is Milestone 2's — the migration runner allows a gap — costs a renumbering if Milestone 2 needs a second version.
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
- Task N1: complete (7e52f40, 9377235; fix round 1, clean). A read can be `ok` with no answers and every job unanswered: F3 handles that.
- Task N2: complete (059f5d6, 38ba00d, 029afd6; fix rounds 2, the last one checked by its own failing tests only). For F3: `onResult` must not await `lookNow`; `clear` gives `'cleared'` or `'away'`, or throws and is then tried again, quietly and not without end; a request that she put a link in place of is never cleared. Not run on macOS or Windows.
- Task N3: complete (190b3a4, 7d42489, 2e924fa; approved, polished). Minor (deferred): eight bold characters in a table's header are a little wider than planned. Not opened in PowerPoint in its final form.
- Task N4: complete (c96c252, c7d3ec8; fix round 1, clean). Minor (deferred): paper says `5–17 min` where Markdown says `Minute 5`; the heading of a split segment does not repeat. The Markdown escaping is a second copy of the one in the lab export: F1 makes it one.
- Task N5: complete (8ede96a, df5c134; fix round 1, clean; last two doc points put right by the joining session). The release job is only seen working at the next release; nested zip tried in the trial kit, not as a release file.
- Task N6: measured, nothing changed: `docs/handoff-timing.md`. R9: the plan asked for 15 runs and a blind comparison; six runs of the lab answered the question, and the one change saved 30 seconds in 4 minutes, so the rest was left out. The skill stays as it is and she need not add it again.
- All five joined; 752 unit tests passed before N5 came in.
- R10: F1 starts before Milestone 1 is on `main`, from `m1-day-one-tools` with Today and the lab kit joined, since only the library is missing there. F2 waits for the library. `main` still gets nothing of this before Milestones 1 and 2.
- Task F1: built (2a8b668), fix round 1/5 (0b8c1a9: three important and five minor addressed), re-review next. Rulings in it: R11 a replaced draft can be read, with `newerId`, but not saved or decided — she may have it open when a newer one comes. R12 batches are only deleted once cleared from the folder — otherwise her files would stay there for good — a batch whose folder never comes back keeps its rows. Still to do: mount `PlansPanel` and the unit's `AskLinks` when the unit page is here (F2).
- Task F1: complete (2a8b668, 0b8c1a9; fix round 1, clean). Minors handed to F3: `newestOther` should sort by rowid alone; `read_sha` is only ever the hash of the file in the folder, never of an import by hand; check what `markJob` and `putBack` return; a test that reads a replaced draft through the channel.
- R13: F2 starts from the library track's branch as it stands (edaadaf), merged in here before Milestone 1's session joins it — its tasks are reviewed and only a last fix wave was open — costs a merge if it still changes.
- Task F2: complete (cb8c81d, c1852b9; fix round 1, clean). Minors (deferred): an emoji-only title becomes `Slides.pptx`; flags made of tag characters turn plain; a unit's folder that cannot be read gives the sentence about a file that is changing.
- Task F3: complete (f13bde1, 58d2a78; fix round 1, clean; crash and lock sweeps by the reviewer found no lost or doubled draft). Rulings: R14 each batch keeps the folder it was sent to (`handoff_batch.dir`), and answers are looked for there too. R15 `Approver` has `takeBack` and `missing`. Minors (deferred to J1): an old hand-off folder on a disk that hangs stops clearing until the app restarts; an older answer first seen later counts as the newer one, if two folders hold different answers to one batch; every saved setting triggers a look; a file sent back to the outbox keeps its name in the batch; the line that hooks up window focus has no test of its own.
- R16: the tracks start from this branch before Milestone 1 is on `main`, because everything they need is here and Milestone 1 is joined in up to 20e251e — costs a merge when Milestone 1's last fixes come.
- `useAutoSave`, `auto-save.ts` and its test were copied unchanged from the students milestone's branch (73bacc5), so that both merge without conflict.
- Tracks started 2027-01-01 23:17 UTC from 295bf26: A on a branch of its own, B on `claude/project-thread-p3iley`, C on a branch of its own.
- R17: on Track C's request, in one commit of theirs: `lesson_outline.class_minutes`; the job's `input` in `Approver.approve`, `Draft` and `DraftViewProps`; `unitId` and `becameId` in `DraftViewProps`; unfinished edits of a saved outline or question set go into Milestone 1's `draft` table and the last complete version stays for printing; `PlansPanel` with no unit on the library page.
- R18: a lab draft's title can be edited on its page, the rest is read only, and `Add and edit` leads to the lab editor (Track B).
- Mac run of the foundation (295bf26, `mac-test/claude-foundation`): test and mac green.
- Milestone 1 is on `main` (5285134) and merged in here. `TeachingFiles` now goes through the library's newer way of waiting for the disk.
- R19: the lab track's note, that `labs:get` needs a fingerprint before a Claude draft may change a lab under an open page, does not apply: a draft from Claude always becomes a new lab and never changes one. The data-handling summary is reworded in J1, step 5.
- Track B: B1 joined (769f768): 1,550 unit tests and the hand-off e2e files pass.
- Paused 2027-01-02 00:08 UTC to save usage, with the tracks. To resume: join A1 (`claude/project-thread-j8gchd` at eb01bad, reviewed; not yet on top of 92a4d1a) and decide the contract changes listed in its `progress-a.md`; A2 (30a0c76) still needs the re-review of its last fixes; B2 is on `claude/project-thread-p3iley` with its review open; C is on `claude/project-thread-7hm1kg`. Then A4 and B3 after Milestone 2, and J1, J2.
- Resumed 2027-01-02. Milestone 2 (2c163ec) merged in; ours is data version 5. A1 joined (eb01bad). The Markdown helpers for typed text are now `src/main/typed-markdown.ts`, beside Milestone 2's `markdown-text.ts` — two versions of one file met, and theirs is used by the export.
- R20: a job's drafts go with the job in the database (`ON DELETE CASCADE`) — Milestone 2's rule for every reference; nothing deletes a job with a draft except "remove for good".
- R21: names in topics: a new or changed topic in the comment bank is refused if it holds any part of any student's name; one word in the wrong case is let through, no topic is ticked for her, and she sees the words before they go (A4) — refusing every such word would block "will" and "mark" — costs her a reworded topic now and then.
- R22: of what Track A asked: `handoff:getAsk` may return `{ ask, files: { materialId, name, complete }[] }`, built by Track A itself. `handoff:send` keeps taking ids only: the gap is milliseconds on a Mac with one person. `TeachingFiles.open` and the sentence on `Help Improve our AI models` wait for J1.
- Whole-app tests: since Milestone 2 there is a second, hidden window, so a test must not take `getAllWindows()[0]` for the main one. Four hand-off tests failed after the merge for reasons in the tests alone (that, a heading matched by part of its text, and a click below the visible page).
- The tracks run one at a time from here: A (re-review of A2's fixes, A3), F4 and A4, then B (review of d9e9060, B3), then C (review of C2, its last fixes), J1, J2.
- GitHub's run of e1518c3, Mac and Linux: green.
- Track A: A2 and A3 joined (d509da1). `main` at 4f0f465 merged in.
- Task F4: `addClaudeRubric` goes through `saveRubric`, so it keeps the same rules as her own rubrics; not marked as a draft, as B3 says. `AskLinks` is on Rubrics and leads to a page that says the form will be here, until A4. The no-student-data test makes its rubric job directly until A4, and its outline takes misconception topics straight from the bank. Done by the joining session itself, without a separate review, to save usage: the whole-branch review at the end looks at it.
- R23: `m3-claude-handoff` is not pushed yet, though F4 names it — the Windows test copy opens the highest-numbered such branch, and the project owner still has to try 0.3.0 there; data opened with ours (version 5) cannot be opened by 0.3.0 again. Until `v0.3.0` is published the work stays on `claude/project-thread-s839ru`, and A4 starts from there.
- The no-student-data test was seen to fail with a student's name put into a form.
- Track A is done and joined (e8a8b08, A1 to A4). 2,665 unit tests pass. The joining session read A4's last fix (46c061a) as a second pair of eyes: fine.
- GitHub's run of b047891: 420 of 422 app tests passed, one failed inside Playwright's `clock.install` before the test itself began (`today.spec.ts`, not ours, passed in every other run). Nothing changed for it.
- For J1, from Track A: the page of what Claude gets does not show that a second attachment of the same name goes as `name (2)`; a scan that takes over 30 seconds to read is refused.
- Next: Track B (review of its work since B1, then B3), then Track C.
- Track B is done and joined (886430c, B1 to B3). For J1: an optional `descriptionMax` for `CriterionFields` (a draft takes 1,000 characters, a rubric 2,000), and let the no-student-data test allow `src/shared/grading/rubric`, so that `approve-rubric.ts` needs no copy of the limits. `LabFacts` and the scrolling tables, from Track B's earlier notes, too.
- Next: Track C. Its drafts branch conflicts with Track A or B in `drafts.test.ts` only. It can link to slides with `/claude-drafts/ask/slide-deck?outline=<id>`.
- The failure in `today.spec.ts` came back, so it was not chance: Playwright's clock goes into every window, and the hidden capture window can still be loading right after first run. Tests now call `captureReady` before `clock.install`. `main` has the same weakness in that test until this milestone is merged.
- Track C joined (fc0cfa9). All tracks are in.
- Task J1: `e2e/claude-loop.spec.ts` (every kind out and back, a failed one asked again, slides from the outline); outlines and questions in the export; search box entries; the data page, still one page; the sentence on Anthropic's setting on the page before sending; a shorter limit for descriptions in a rubric draft; a library test that could count a half-written file. R24: a batch with a job that failed stays in the folder until she asks again or removes it, as the store has it — she may still want it. R25: step 6, the trial with Claude for each kind, is left out — each kind was tried in the first wave and nothing in the formats or instructions changed since, and the owner asked for no more trials without need — costs a surprise that the teacher's own check would find.
- Task J2: version 0.4.0, `docs/mac-checklist-m3.md`.
- Deferred from the tracks, for `docs/m3-decisions.md`: the library says for a moment that a slide file is missing while it is still scanning; a left-out question that lacks something blocks approving, with a sentence; the picture of a title slide with many points can differ in layout from the file; two attachments of one name; a scan that takes over 30 seconds to read.
