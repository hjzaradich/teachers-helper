# Milestone 2: decisions and deferred items

Copied from the milestone's ledgers when it ended on 2027-01-02. The ledgers themselves are in the git history of `.superpowers/sdd/2027-01-01-m2-students/`. Each ruling says what was decided, why, and what it costs if wrong. The choices listed at the end of the milestone's plan count as rulings too. Rulings about the running of the work alone are left out.

## Shared start, joins and the end

### Rulings

- P1 Ruling: `Tone` is defined in `src/shared/people/types.ts` once F1 lands, and `draft.ts` imports it from there; until then N5 keeps its own — one definition — costs nothing if wrong.
- Task N2: Ruling: a lone `a` or `i` without a dot is not an initial, and a near miss on a first name also reads the last name after it — `jordan a bit late` must not go to Jordan Adams by itself, and dictation writes `Jorden K.` — costs an extra choice now and then.
- Task N2: Ruling: `ana lab was messy` stays tagged Lab skills — the box shows the tag before she saves — costs a word in the text if wrong.
- Task F1: review of 86900fb..e7abe05 approved, four minors. Ruling: a level must belong to its criterion in the schema itself; no CHECK lists, because a new value would need a table rebuild and the main process validates — costs nothing if wrong. The other two minors are fixed in the same round, since the version freezes at F5.
- Task N4: review found one Important: a single role never passes on. Ruling: students without a role last time come first — otherwise some never get one — costs nothing if wrong.
- Task N2: review found that `one` was not certain: `jordan is late` chose Isaacs. Ruling: rule 2 is stricter, as the plan now says — a note on the wrong student is the worst failure — costs an extra choice now and then. Fix rounds 1 and 2 of 5: 9b49e8e, 58026eb.
- Data protection review (thread "Check how the app protects data"): three items. Ruling: 1) new keys as a separate step in Settings, task F6, no loss for an ordinary passcode change; 2) deleting student data and older copies was already P5; 3) the database's memory is overwritten at a lock, F6 — costs one more task.
- Ruling: every work sample has its own key in its row — new vault keys then need no rewriting of files, and backups can share them — costs a column.
- Ruling: `useAutoSave` takes the place of `beforeLock`, because Milestone 1 settled on saving while typing — costs under a second of typing at a lock from the menu.
- Ruling: in a pasted list with one cell too many, two cells are joined as last and first name — two last names are common, and she sees the list before it is saved — an unheaded extra column can read wrongly.
- Ruling: a lone backup folder no longer holds the samples, `TH-attachments` beside it does — keeps backups small — someone who copies one folder by hand must take both; J1 says so in the install page.
- Ruling: the 30 days of a sample's file without a row start again after a restore — else restoring an old backup would delete newer samples at once.
- Task F6: Ruling: after a lock the SQLite program's memory, its database file, the data key and the plain buffers the vault made are overwritten. Out of reach: text JavaScript itself copied (what she typed, rows that were read, passcodes), and small pieces that Node's decryption and JavaScript free without clearing. Quitting ends them all.
- Task F6: Ruling: the new backup is made before the earlier ones are deleted, and none is deleted if it fails — she is never without a backup — costs her a second try when the folder is not there.
- Task F6: Ruling: a restore first keeps the keys that are there as `vault.keys.kept-*`, then puts the backup's keys and last its data in place; keys already waiting stay until then — an unlock tries them all, so no crash leaves data without its keys — costs one more file name for an unlock to know.
- Task F6: Ruling: a backup waits up to 5 seconds while the keys and the data are being changed, and then fails with a sentence — else it could pair old data with new keys — costs a backup in that rare case.
- Task F6: Ruling: keys that are not needed after a cut-short change are renamed to `vault.keys.interrupted-*`, not deleted; `Vault.removeSetAside()` deletes those, the copies from before a restore and damaged data files. For P5: call it too.
- Task F6: Ruling: with "Someone may know my passcode" the new passcode must differ from the current one — the same one would protect nothing.
- Ruling: `secure_delete` and the other settings are set again after each export, as Milestone 1 does, although sql.js 1.17 keeps some — costs nothing.
- Asked for by Track G: unfinished rubric edits, `rubrics:get`, `comments:accept`, `Printer.saveFile`. By Track P: `RosterEntry` with an id for a student who is there already, `former` in `classes:get`, undo of a deleted note or contact. All added on the joining branch. Ruling: a deleted note is held in the main process for five seconds or until a lock, whichever is first — costs nothing.
- Ruling: a practice class gets " (practice)" after its name where a class of hers has that name — no two classes may share one — costs nothing.
- Joined Track G (a93c6f1). Ruling: `isScoreFinal` in `features/people/final.ts` is the one answer for P3 and S3: the classes the student is in now, one Final is enough; else the classes they left; after a deleted class it is not final — costs one function if wrong.
- Found by Track S: when memory runs short, Chromium writes the Blobs of a page to `blob_storage` in the app's folder, unencrypted. Shown by a test first. Ruling: every window uses the in-memory session of `security/app-session.ts` (`partition: APP_PARTITION`), with the same network block and refusals; the default session keeps both too — nothing in the app relied on Chromium's own storage — costs one line per window. A new window must name the partition, or its page is not served.
- Ruling: the lab editor keeps saving only after a pause, while the rubric editor also saves on leaving a field (`sendOnLeave`) — no change of Milestone 1 without need — costs one line later.
- Ruling: the help line about health, accommodations and discipline comes into quick capture and the contact form, rather than a weaker sentence on the page — the spec wants it kept out everywhere — costs a line in the box.
- Ruling: the scores file carries no practice line, as a line would break the file for a spreadsheet; its name says the class — an exception to the constraint — costs nothing with made-up students.

### Deferred and accepted

- `vault.ts` is long; what reads, mends and replaces the keys files could move to a file of its own.
- The cut of a sentence on a conference sheet can stop at "e.g.". Comments without a topic never make a goal.
- Typed text goes without a question in the assignment form, "Save to the bank" and the task editor on Today.
- New keys leave the keys of older work samples as they are, so an old passcode with an old backup still opens those. The data page says so of old backups as a whole.
- The scores file, the daily reminder and a task title with a typed name carry no practice line.
- After "Load the practice class" in Settings the button is gone, and the focus with it.
- The log shows `Refused today:get: locked` now and then at a lock. Harmless.
- To be seen on a Mac: whether a print window asked for just before class view can come up on the projector.
- A surname alone, or a name typed in the wrong case, can get into the text of a comment in the bank, and the bank outlives "Delete all student data". The question before that deletion says so. The text never goes to Claude.
- Settled for Milestone 3, because topics are planned for requests to Claude: a new or changed topic is refused if it holds any part of the name of any student, in the bank as well as when a given comment is saved to it. One word in the wrong case is let through, since many names are ordinary words ("will", "mark"). So topics are never ticked for her when she asks Claude, those she wrote say so, and she sees the exact words before they go (Task A4).

## Classes, students and notes

### Rulings

- Ruling: a typed name equal to that of a student she already has asks whether it is the same student — otherwise one student would be split in two — costs one more question.
- Ruling: the class page lists those who left, with `Add back` — "one who comes back" needs a way — costs a little space.
- Ruling: `Delete student` is on the student page, with a question, and takes the files of work samples too — the channel exists and the plan names no place — costs a button to move.
- Ruling: deleting a class deletes students with no enrolment anywhere else, those who left this class included, and the question counts them — nobody is left unreachable — costs old notes of a student who left, after a warning.
- Ruling: a form that saves as typed also has `Cancel`, which puts back what was there when it opened — a pause can otherwise leave half a name for good — costs one more button.
- Ruling: `Who haven't I noticed?` starts closed on the class page — the roster is right above it and would be listed twice — costs her one click.
- Ruling: after Delete all student data, empty practice classes and practice assignments stay until `Remove the practice class` — what stays is classes without students — costs one more press.
- Ruling: with the box ticked a new backup is made before the old ones go, as for new keys — she is never without one — costs a second try when the folder is not there.
- Ruling: after a deletion cut short, an `app_value` note makes the next start say that old backups may still hold student data — the window is gone by then — it can also show when the rest did finish, or after restoring that backup; pressing again clears it.
- Ruling: a deletion cut short is finished by its own action, `Finish deleting`, which removes old copies and backups and no rows; `Leave them` takes the note away. It replaces "pressing again clears it" — following the banner must never delete students added since — costs two small channels in `contract/people.ts`.
- Ruling: Finish deleting removes only backups from before the deletion was saved; when the dates cannot be trusted it keeps them and says so — a backup lost is worse than one she must delete by hand — costs her a manual step in a rare case.

### Deferred and accepted

- The question before deleting a class repeats the main process's rule in the screen.
- With two identical pasted lines, removing the first gives the other its correction; she can see it.
- Dragging near the edge does not scroll the seating chart.
- "Discard changes" can be refused when the old name has been taken meanwhile.
- The list of who had no note does not move on at midnight by itself, and new students head it. The speed of the search is tested loosely (67 to 92 ms measured).
- The questions of deleting a tag, a class and a student do not all give the focus back. Undo of a new contact does not refill the form.
- A backup finished in the instant "Finish deleting" lists the folder goes too. A clock that was behind at the deletion makes old backups look newer.

## Grading

### Rulings

- Ruling: after a lock, opening the same class's scoring again starts at the student and criterion she was at. The window remembers only their ids, until the app quits — the app opens on Today after every unlock — costs a few key presses after a quit.
- Ruling: the wording of an assignment's rubric can still be changed while a class is Final — no score changes, and a typing error on a slip must be mendable — costs a check if wrong.
- Ruling: a student who has left the class is not on the score sheet, so not in What came up, slips or the scores file either; the scores stay with the student — spec and plan say they are not needed for Final — costs a filter if wrong.
- Task G2: Ruling: a half-typed bank entry is lost at a lock — the plan keeps unsaved text for forms that take more than a minute, and a phrase is a line or two; comments on students do save as typed — costs her a sentence now and then.
- Task G2: Ruling: saving a comment of her own to the bank also gives that comment the kind and topic she picked, so a wrong idea counts in What came up; its text does not change — otherwise she names a misconception and the count ignores it — costs a small edit if wrong.
- Task G3: Ruling: choosing a level for a student marked missing or excused takes the mark away — she is plainly scoring, and the levels underneath are kept either way — costs an extra M if it was a slip.
- Task G4: Ruling: a score row belongs to the assignment, so a student who is in two of its classes is locked as soon as one of the two is Final — else a final score could change — costs a reopen in a rare case.
- Task G4: Ruling: while names are hidden, comments show `{name}` and can be edited; one that names a classmate is not shown until names are back; notes (N) are off, because a note belongs to a named student — costs a key press to show names.
- Task G4: Ruling: a class with no students cannot be made Final; an assignment that is Final can still be renamed or deleted, and a comment from it can be saved to the bank — none of these changes a score.
- Task G4: Ruling: with names hidden, a comment that names someone no longer in the class, or a first name in lower case, still shows — catching these would also hide words such as grace and will — costs a name seen in a rare case.
- Task G4: Ruling: a note can still be written while a class is Final, because it is not part of the score.
- Task G5: Ruling: with names hidden, What came up lists codes in the shuffled order of scoring, not in class order — class order would tell who is who — costs nothing.
- Task G5: Ruling: a student who joins a Final class with a complete score from the assignment's other class counts as scored on its slips and in its file — the score is complete, and only a move between two classes of one assignment leads here — costs a slip printed a little early.
- Ruling: where two students on a sheet have the same name, the code follows it on the screens and the slips — a number would not say who it is — costs a wording change.
- Ruling: in the scores file a criterion whose weight is not 1 says so in its heading, because the points shown are the level's own.

### Deferred and accepted

- The question before deleting an assignment does not say how many scores go with it.
- While scoring by criterion, a missing row below the last one that is not marked is reached by mouse or from below only. The sentence about a last name also shows for a middle name.
- A second page of one very long slip carries no name; level texts print without their line breaks; scores left from a deleted class still lock the wording-only rule.
- A topic with a word that is also a student's last name, such as `Brown algae`, is refused when a comment goes to the bank. "What came up" gives no reason if the class itself cannot be read.

## Quick capture and class view

### Rulings

- Ruling: a line half typed in the capture box is lost at a lock — Q2 names that outcome and its test, and Review Focus 2 asks for keeping only in P3 and G3 — costs one line of typing. A click elsewhere keeps it.
- Ruling: class view of a practice class shows the practice line, once — the constraint says everything shown about made-up students carries it, and it says nothing about a student — costs a line on the projector.
- Ruling: the end of a running timer is kept in the window outside the screen, and its moment in the main process — it must survive a lock by sleep without a new channel — costs nothing if wrong.
- Ruling: a student in several classes is one student in the box, with the class names joined — the note is about the student — costs a longer line.
- Ruling: `keep_apart`, `picked` and `group_member` leave out students who are not enrolled now (from F1).
- Ruling: Undo puts the line back in the field and the box stays open; an undo is used up by any try; a line too long for a topic or a title is cut there and kept whole in the outcome or the notes — costs nothing if wrong.
- Ruling: a task saved from a line that names one student is linked to that student (`studentId` in `capture:save`) — deleting the student must take it along — costs a small contract change.
- Ruling: when more than three students fit, the box says so — a missing name must not read as "not in my class" — costs a line of text.
- Ruling: pressing the shortcut again keeps the line, only Escape clears it. ⌃ with the usual command letters is refused as a shortcut — costs a few combinations.
- Ruling: the capture window fits its height to what it holds, through a small channel `capture:fit` — 420 high and nearly empty looks broken — costs a channel.
- Ruling: `shortcut` leaves `settingsPatchSchema` (`src/main/settings.ts`, shared): only `capture:setShortcut` may change it, which checks it.
- Ruling: when a pair cannot be kept apart with the sizes she chose, no groups are shown and the last grouping stays — groups with that pair in them would be on the projector before she could see it — costs a second try with other sizes.
- Ruling: `Seats` starts as the room sees it, front of the room at the top, which is "from the back"; "from the front" turns it around for her, standing at the front — the other way round is wrong for whoever reads the wall — costs a label.
- Ruling: the unlock screen in class view still shows the notes about a restore or new keys — they say which passcode works and name nobody — costs a line on the projector in a rare case.
- Ruling: whoever is unticked as absent is not picked by `Pick a name` either — costs nothing if wrong.
- Ruling: a class that is really gone also waits for her click before Today is drawn — the projector may be on — costs a click in a rare case.
- Ruling: a refused lock in class view is said only after she leaves, as the spec has it for save warnings; the app tries again by itself when idle — costs a surprise in a rare failure.
- Ruling: ⌥T on a word that is also a name ("will call home") links the task to that student; the box says so, and Undo is there — costs a task that goes with the student if she misses it.

### Deferred and accepted

- Enter on a second line within the milliseconds of saving the first does nothing; the line stays.
- `UnlockForm` of the capture box repeats some of `screens/Unlock.tsx`.
- The samples banner that is kept through a lock in class view has no test of its own.
- A Mac lets two apps have the same shortcut and does not say so.

## Work samples, conference sheets and export

### Rulings

- Ruling: a file is stored as soon as it is dropped, titled after the file, and its title and assignment are then fields that save by themselves — a lock then loses nothing — costs her a Delete when she dropped the wrong file.
- Ruling: a sheet keeps, beside its content, the scores and missing work it was drafted from. Changed means different from those, not from what is left on the chart; saving accepts only points and missing work found there — so taking a point off is no change of scores, and no percent can be made up — costs a few bytes per sheet.
- Ruling: points and missing work are ticked on and off, so that one taken off can be put back — the plan names no way back — costs nothing.
- Ruling: every change on a sheet saves as she types, without a Save button; there is no kept draft beside it — the sheet is the draft — costs nothing.
- Ruling: a chosen sample with no thumbnail gets one on the sheet's page before it prints, by the same code as the panel — else the paper would lack a picture — costs a moment.
- Ruling: the SQLite copy in the export loses the sample keys too — the files are beside it already decrypted, and a key that opens an encrypted file has no place in plain files — the readme then says what was left out.
- Task S1: Ruling: the Critical is put right with a session in memory for the main window, which belongs to the joining thread: asked on 2027-01-02. The foundation's `sample-image.ts` has the same fault, so nothing within this track would do — the rule that no readable copy reaches the disk is binding.
- Task S1: Ruling: an assignment belongs to a student if a class they are or were in has it, or if they have a score for it; an empty title is refused and the old one stays — costs nothing if wrong.
- Task S2: first version f9cad00. Ruling: the viewer carries the practice line too, as it covers the one on the page — the constraint says everything shown — costs a line of height.
- Task S2: Ruling: fit to width also enlarges a narrow picture; the arrows stop at the first and last sample — costs nothing if wrong.
- Merged `m2-students` at f20b847: every window now has a session in memory, which closes the Critical of S1. Ruling: no second test with real samples — its test fills a page with Blobs under simulated memory shortage, and another checks that all windows share that session; samples take the same way — costs a test if wrong.
- Task S3: Ruling: if she takes off every score, or all missing work, that part is left off the paper — "None" would be untrue — costs nothing.
- Task S3: Ruling: at most six missing assignments are printed, the newest, then "and N earlier"; the screen says so — the sheet is one page — costs her a look at the student's page.
- Task S3: Ruling: an entirely empty sheet may be approved; an approved sheet whose scores have changed may be printed, marked on the screen; a renamed assignment counts as changed — she decides — costs a check if wrong.
- Task S3: Ruling: a deleted sample drops off the paper without taking the approval away, and captions are the titles as they are now — costs nothing.
- Task S3: Ruling: every class sheet without one is drafted in one step, which never touches one that is there — one call per student took over 5 s — costs one channel.
- Task S3: Ruling, narrowing the one on changed scores: a sheet that holds a score or missing work of an assignment that is no longer final can be neither approved nor printed until she brings in the new scores or takes it off; a changed score of a final assignment only marks the sheet — the spec says only final scores appear — costs her one press. Words drafted from a comment on a reopened assignment stay: she edited and approved them.
- Task S4: Ruling: a second new reason, `left-behind`: the half-made folder could not be removed after a lock or a failure, and a banner tells her to delete it — else "nothing was left" could be untrue.
- Task S4: Ruling: students in no class any more get a folder of their own; draft scores are in the pages, marked as not final; an assignment's copy of a rubric gets a page only if it differs; conference sheets are in the tables only — the export is her own record — costs nothing.
- Task S4: review: two Important. A lock late in the export went unnoticed: fixed (5c24826, 343a0cd), a lock at any time before the last file ends it. Repeated escaping logic: Ruling: left for J1, as this track may not edit labs.
- Task S4: Ruling: indentation and empty lines of a note are kept as hard spaces — the brief says as typed — a text search for two plain spaces misses them.

### Deferred and accepted

- The arrows always step between samples, so a wide picture at actual size moves sideways only by mouse or trackpad.
- The conference list and the export still run some queries once per assignment. Measured before the criteria were read together: up to 420 ms for a class, 0.75 s for an export of 150 students.
- Starting another export takes away the notice of a half-made folder. A student's page in the export says "could not be read" for a sample deleted meanwhile.
- To be timed on a Mac: the PDF of a whole class with two pictures each (the limit is 10 seconds), and heavy scans.
