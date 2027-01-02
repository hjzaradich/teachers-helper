# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m2-students.md, track S (sheets and samples)

Branch `claude/project-thread-bxd3l7`, from `m2-students` at 9be20f6. Track review base: 9be20f6.

## Pre-flight

| Tasks | What one makes and the other needs | Found |
|---|---|---|
| S1, S2 | `SamplesPanel`, `samples:bytes`; the viewer opens from the panel | agree |
| S1, S3 | `listSamples`, thumbnails for the sheet | a sample never shown yet has no thumbnail. See rulings |
| S1, S4 | reading a sample with the key in its row | agree; one shared function in `samples.ts` |
| S3, S4 | nothing shared but the folder | agree |
| S1, P3 | the slot on the student page, `Attach work sample` | agree |
| S4, settings | the export's channel and its panel | shared files: asked of the joining thread |

| Task | Agrees with itself |
|---|---|
| S1 | not quite: the contract has `samples:update`, the text a title before attaching. See rulings |
| S2 | yes |
| S3 | not quite: no channel for `Bring in the new scores`, and a point taken off by hand would look like changed scores. See rulings |
| S4 | not quite: the SQLite copy in the export also holds `sample.key`. See rulings |

- Ruling: a file is stored as soon as it is dropped, titled after the file, and its title and assignment are then fields that save by themselves — a lock then loses nothing — costs her a Delete when she dropped the wrong file.
- Ruling: a sheet keeps, beside its content, the scores and missing work it was drafted from. Changed means different from those, not from what is left on the chart; saving accepts only points and missing work found there — so taking a point off is no change of scores, and no percent can be made up — costs a few bytes per sheet.
- Ruling: points and missing work are ticked on and off, so that one taken off can be put back — the plan names no way back — costs nothing.
- Ruling: every change on a sheet saves as she types, without a Save button; there is no kept draft beside it — the sheet is the draft — costs nothing.
- Ruling: a chosen sample with no thumbnail gets one on the sheet's page before it prints, by the same code as the panel — else the paper would lack a picture — costs a moment.
- Ruling: the SQLite copy in the export loses the sample keys too — the files are beside it already decrypted, and a key that opens an encrypted file has no place in plain files — the readme then says what was left out.
- Asked of the joining thread, 2027-01-02: `conference:refresh` and `available` in `contract/conference.ts`; leave to change `ipc/handlers/export.ts`, the export channel's reasons and `ExportPanel.tsx` for S4.
- The joining thread said yes to all of it, and that small additions to `contract/conference.ts` and `contract/samples.ts` need no asking: each in a commit of its own, listed here. A refresh takes an approved sheet back to a draft.
- Task S1: first version 74997ad. Review: one Critical (Chromium writes the window's blobs, readable, to `blob_storage` in the user data folder when memory is short, because the window uses a session kept on disk), no Important, six minor.
- Task S1: Ruling: the Critical is put right with a session in memory for the main window, which belongs to the joining thread: asked on 2027-01-02. The foundation's `sample-image.ts` has the same fault, so nothing within this track would do — the rule that no readable copy reaches the disk is binding.
- Task S1: Ruling: an assignment belongs to a student if a class they are or were in has it, or if they have a score for it; an empty title is refused and the old one stays — costs nothing if wrong.
- Task S1: HEIC has never run for real; its test needs a `mac-test/*` run.
- Task S2: first version f9cad00. Ruling: the viewer carries the practice line too, as it covers the one on the page — the constraint says everything shown — costs a line of height.
- Task S2: Ruling: fit to width also enlarges a narrow picture; the arrows stop at the first and last sample — costs nothing if wrong.
- Merged `m2-students` at f20b847: every window now has a session in memory, which closes the Critical of S1. Ruling: no second test with real samples — its test fills a page with Blobs under simulated memory shortage, and another checks that all windows share that session; samples take the same way — costs a test if wrong.
- Tasks S1 and S2: fix round 1/5 (S1's six minors; S2's Important, the practice line, and four minors; 752b86c, 61be82b), diff read by the managing session. Task S1: complete (74997ad..61be82b). Task S2: complete (f9cad00..61be82b)
- Shared files changed by this track: `contract/samples.ts` and one line of `features/people/timeline.ts` (752b86c: `hasThumb` is gone, nothing used it).
- Task S2: minor (deferred): arrows always step between samples, so a wide picture at actual size pans sideways only by mouse or trackpad. `pdf-sizes.ts` repeats the opening and closing of a PDF in `sample-image.ts`, which also keeps its own copies of three sentences and of 2000: for J1. Heavy real scans were not timed.
- Task S3: first version 3ae7a57 (contract), ce030f6. Shared file changed: `contract/conference.ts` (`conference:refresh`, `available`, `replace` on `conference:draft`, `conference:draftMissing`).
- Task S3: Ruling: if she takes off every score, or all missing work, that part is left off the paper — "None" would be untrue — costs nothing.
- Task S3: Ruling: at most six missing assignments are printed, the newest, then "and N earlier"; the screen says so — the sheet is one page — costs her a look at the student's page.
- Task S3: Ruling: an entirely empty sheet may be approved; an approved sheet whose scores have changed may be printed, marked on the screen; a renamed assignment counts as changed — she decides — costs a check if wrong.
- Task S3: Ruling: a deleted sample drops off the paper without taking the approval away, and captions are the titles as they are now — costs nothing.
- Task S3: Ruling: every class sheet without one is drafted in one step, which never touches one that is there — one call per student took over 5 s — costs one channel.
- Task S3: minor (for J1): the class list takes 110 to 420 ms with 11 assignments, mostly one query per criterion in `people/timeline.ts`.
- Task S3: review: one Important (an approved sheet still prints a score whose assignment was reopened since), five minor.
- Task S3: Ruling, narrowing the one on changed scores: a sheet that holds a score or missing work of an assignment that is no longer final can be neither approved nor printed until she brings in the new scores or takes it off; a changed score of a final assignment only marks the sheet — the spec says only final scores appear — costs her one press. Words drafted from a comment on a reopened assignment stay: she edited and approved them.
- Task S4: first version 644b0e9..d8d2d12. Shared files changed, each allowed: `ipc/handlers/export.ts` and one line of `main/index.ts` (28b9aa5), the export channel's answer (644b0e9), `components/ExportPanel.tsx` (d8d2d12).
- Task S4: Ruling: a second new reason, `left-behind`: the half-made folder could not be removed after a lock or a failure, and a banner tells her to delete it — else "nothing was left" could be untrue.
- Task S4: Ruling: students in no class any more get a folder of their own; draft scores are in the pages, marked as not final; an assignment's copy of a rubric gets a page only if it differs; conference sheets are in the tables only — the export is her own record — costs nothing.
- Task S4: minor (for J1): escaping and reserved names repeat parts of `labs/markdown.ts`. Reading the timelines blocks the app for about 0.75 s with 150 students.
- Task S3: fix round 1/5 (the Important and six others; d5d5f8a): main refuses to approve or print work that is no longer final, by assignment id; one function makes the chart. Re-reviewed with the whole track.
- Task S4: review: two Important. A lock late in the export went unnoticed: fixed (5c24826, 343a0cd), a lock at any time before the last file ends it. Repeated escaping logic: Ruling: left for J1, as this track may not edit labs.
- Task S4: Ruling: indentation and empty lines of a note are kept as hard spaces — the brief says as typed — a text search for two plain spaces misses them.
- The Mac run at ce030f6 (S1 to S3 as first built) is green.
- HEIC: its test ran and passed on GitHub's Mac at ce030f6 (the one skipped test there is the refusal, which is for other machines).
- Whole-track review at e9d5fe3: ready to join, no Critical, no Important; the fix rounds of S3 and S4 verified there. Three of seven minors fixed (d36062d contract flag `unfinished`, 4bb0230), diff read by the managing session. Task S3: complete (3ae7a57..4bb0230). Task S4: complete (644b0e9..4bb0230). Track S: complete.
- minor (for J1): raise the vault's limit of listeners, of which about nine of ten are taken (`setMaxListeners`); one helper for `answer`, `isLocked`, `logFailure` and `codeOf`, which samples, conference, export, delete-all and backup share or repeat.
- minor (deferred): starting another export takes away the notice of a half-made folder, as banners cannot be closed; a student's page in the export says "could not be read" for a sample deleted meanwhile.
- minor (for J2, on a Mac): time a whole class's PDF with two pictures each (limit 10 seconds), and heavy real scans.
- Checks at 4bb0230: 1969 unit tests, lint, type check, conference and export end-to-end files. `samples.spec` last ran in the cloud at ce030f6.
