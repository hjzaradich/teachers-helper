# Milestone 1: decisions and deferred items

Copied from the milestone's four ledgers when it ended on 2027-01-01. The ledgers themselves are in the git history of `.superpowers/sdd/2027-01-01-m1-day-one-tools/`. Each ruling says what was decided, why, and what it costs if wrong. The choices listed at the end of the milestone's plan count as rulings too.

## Foundation, joining and final review

### Rulings

- P1 Ruling: `DayWatch.unlocked()` runs before `vault:state` is broadcast to the windows — otherwise Today could be drawn without the checklist that starts that day — costs nothing if wrong.
- P2 Ruling: a Milestone 0 test that counts backups or saves after first run may be changed to allow for the starter content being added, but never to check less — costs nothing if wrong.
- P3 Ruling: `setNow` in the test hooks moves `ctx.clock` only, not timers or auto-lock — costs a test edit if wrong.
- Ruling: equipment keeps only `perGroup`. One for the whole class is written as a fraction and rounded up per section — at most one thing too many on a prep sheet — costs a schema change in three places if wrong.
- Task F1: Ruling: notes are kept as typed; a finished task cannot be starred; a link to something that is gone is refused — costs nothing if wrong.
- Task F2: Ruling: `done_at` is added to migration 2 itself, not as version 3 — no data file has been opened with version 2 yet, since the milestone branch does not exist — costs nothing if wrong.
- Task F2: Ruling: the four minors go into the same round, because the tracks cannot edit those files — costs one short round.
- Task F2: Ruling: `createHashRouter` in place of `<HashRouter>`, so that C1 can ask before changes are lost — costs nothing if wrong.
- Task F3: review of b6509f6..c146095 approved, six minors. Ruling: fix them in one round, since the tracks cannot edit these files — costs one short round.
- Ruling: two things Milestone 0's final review left are added here as F4 (split `src/main/index.ts`: backup timing, lock before quit) and F5 (`Make a new recovery code` in Settings). Neither touches a track's files, so they run beside the tracks — costs nothing if wrong.
- Task F5: Ruling: the code page tells her to keep the old code until the new one is saved, and printed sheets carry the date — a sheet whose code was never saved would otherwise look valid — costs a wording change if wrong.
- Asked for by Track A: `isRealDate` refuses years outside 2000 to 2100, since a date field takes "27" as the year 0027 and calls it valid. `yearHint` adds what to do about it. Ruling: the range — she plans this year and the next — costs one line if wrong.
- Ruling: masking tape counts once per run in the starter labs, not per section — five sections share a roll, and the spare makes it two — costs three words if wrong. It is the only reusable thing that was per section.
- Ruling: the passcode minimum stays at 6 characters, as the project owner decided.
- Ruling: migration 3, `unfinished edits`, adds `draft(key, content, updated_at)` with `src/main/repos/drafts.ts`. Track C asked for it: the app locks by itself after 15 minutes, and a half-written lab must not go with it. Milestone 2 takes version 4 — costs an unused table if wrong.
- Ruling: once the lab editor keeps its edits there, a quit or a closed window needs no question.
- J1b: Ruling: the page that shows a new recovery code does not close on Escape — a stray key could drop a code she has just printed — costs nothing if wrong. Ruling: after a whole screen gives way to another, focus stays at the start of the new screen, as on every change of screen — costs a few keystrokes. Ruling: "please try again" stays in the two places the plan words that way.
- Ruling: a reminder time that is changed counts anew that day; otherwise one a day — "one notification a day at a time she sets" is about the settled time, and a new time that stays silent looks broken — costs a second notification on a day she changes the time.
- Ruling: the first commit, made on GitHub, carries the owner's account name as author. Left alone: rewriting published history is the owner's choice.
- Ruling: `secure_delete` goes on now, with one VACUUM for older data — deleted text must not go out in an export, and Milestone 2 depends on it — costs a little time at a save.
- Final fix wave: 67ef032..c260ae9, all eight points addressed, re-review clean, four minors. Ruling: the one-line minor (a `VACUUM` before each export) is taken at once, because `secure_delete` alone left 3 of 4,359 deleted texts behind in a test — costs a moment at each export.

### Deferred and accepted

- Task F1: minor (carried to F2): changing a task that is gone must say so; a test of the cascades in migration 2, which cannot be edited once pushed to the milestone branch.
- Task F2: minor (carried to F3): a stray duplicate comment above `App()`; the rest of the suite plus the packaged app run in F3.
- Task F3: minor (carried to F4): a PDF that hangs while being made can use up the quit limit and cost the quit backup; give the making a limit of its own.
- Task F5: minor (deferred to J1): `vault:checkPasscode` and `export:checkPasscode` do the same.
- Task J1 (the pieces together, without the pass over the screens): complete (commits 37bc30b..e739ccd, review clean, four minors carried to J1b). "On Today" in the lab page is true.
- J1b: minor (deferred): a checklist's name on Today opens the top of Checklists; two missing units with equal names in one course look the same in menus.
- minor (deferred): the limit on hung disk work does not count folder scans, the trial of a new folder in Settings, or backups, so several at once on a dead drive could still hold up a save.
- minor (deferred): with three healthy pieces of library work under way, a click is told after 2 seconds that the disk does not answer.
- minor (deferred): "Only labs I have the equipment for" hides the natural selection lab until the sets of beans and kernels are checked off too.
- minor (deferred): allowing the Documents folder during setup means quitting, which starts setup over with a new recovery code. `docs/install.md` says so; the app does not.
- minor (deferred): data made with a version before the final fixes, as on the Windows test copy, keeps the old starter lab contents.

## Track A: Today, checklists, school setup, reminders

### Rulings

- R1 Ruling: a ticked task goes to `Done`, which stays closed, and focus goes to the button that opens it. Tests in `today.spec.ts`, `persistence.spec.ts` and `smoke.spec.ts` that look for a ticked task open `Done` first, and check no less. The last two files are in nobody's row, so the joining session is told — costs a small change to one screen if wrong.
- R2 Ruling: the `Checklists` section on Today is always shown, with a link to the checklists screen — otherwise nothing leads there — costs one line if wrong.
- R3 Ruling: a list of units or labs that cannot be had is left out of the editor's choices, and the link the task has now is always among them, so that saving never clears it — costs nothing after the join.
- R4 Ruling: a start must also not be before `active_since` when there is an earlier one, so that time spent turned off starts nothing. Turning a weekly or monthly checklist on starts one only if none is open from the current period, so that off and on again loses no ticks — costs one condition if wrong.
- R5 Ruling: deleting a template closes the checklist that is open from it — nothing else could ever close it — costs nothing if wrong, the items stay in the data.
- R6 Ruling: the summary says plainly what is not encrypted: teaching files, the index of them, settings and exports — costs one sentence if wrong.
- R7 Ruling: for the reminder, a checklist counts on a day if one that started that day has something left, or one would start that day. The held dates are brought up to date at every change, not only at a lock — costs nothing if wrong.
- Task A1: review of 0dff59e..75906bd: two Important. Ruling: the wrong backup warning is for the joining session and blocks the join, not A2 — costs nothing if wrong. Ruling: the three small ones in Track A's files go into the same round.
- Task A1: `lastOkAt` put right by the joining session in 3419bc7. Ruling: with neither a last backup nor an error, the check at unlock has not ended, so Today does not warn yet — costs nothing if wrong, since a failed backup sets the error.
- R8 Ruling: a corrected date must not take ticks out of use. A start that comes from a school date counts as the same one, and starts nothing, when it is 21 days or less (grading period) or 180 days or less (start and end of year) after the newest one's `started_on`. This also keeps one she began early with `Start now` — a real second start that close would need `Start now` — costs two numbers if wrong.
- R9 Ruling: turning a checklist on, or changing its repeat while it is on, starts it at once if it is due by the same rule that the next unlock uses — otherwise the screen says something untrue — costs nothing if wrong.
- Task A2: Ruling: the four small findings go into the same round, and with them the backup warning that must not flash right after an unlock (see A1).
- R9, second part replaced. Ruling: a changed repeat counts from today (`active_since` becomes today). With one in use, that one stays, as the plan says, until the new rule's next date. With none in use, it is as if the checklist were just turned on — costs nothing if wrong.
- Task A3: Ruling (for the final fix wave): text whose save was refused is dropped at a lock, not kept in the window — after a restore it could overwrite the restored answer, and a lock should leave nothing typed behind — costs an over-long answer at a lock if wrong.
- Task A4: review of 6a8fd90..a84e3ef: one Important, partly plan-mandated. Ruling: the spec decides ("exactly what the Claude hand-off sends"), so the page says that Claude is an online service, that this version sends it nothing, and what a later one is planned to put in a request, and it promises only that the app puts no student records in — costs a sentence if wrong. The smaller wording findings go into the same round, except the address of the source code, which the owner may not want on paper given to a school.
- Task A5: built (a84e3ef..8c6ea8f), in review. Ruling: a Mac that slept all night through the time reminds when it is opened that day, and never for a day that is over — costs one condition if wrong.
- Task A5: review of a84e3ef..8c6ea8f: two Important. Ruling: a lock takes back the notification with a title in it, since while locked only the generic line may show; Today shows the same after the unlock — costs a missed notification if wrong. The cost of working out the held dates and the unsupported branch go into the same round.
- Task A5: fix round 1/5 (6 addressed; commits e4080b0..f6a357b), being checked with the whole track. Held dates: 18 ms to 2 ms on small data, 279 ms to 15 ms on very large. Ruling: no index on `checklist_item` — 15 ms only with years of lists — costs one migration later if wrong.
- R10 Ruling: R8 holds for weekly lists too, with 3 days, and for monthly ones, with 7: a list begun on a Friday or Sunday is the one for Monday, and keeps its ticks. The days are counted only from a list begun since `active_since`, which also settles the deferred line under A2. The screen shows when a list in use starts again — a Friday list turned on that Wednesday is the one for that Friday — costs two numbers if wrong.
- R11 Ruling: a prep task shows the weekday only from today to six days ahead, otherwise its date, and says when it is overdue, though the plan names only the weekday — costs nothing if wrong.
- R12 Ruling: leaving a screen with something typed and not saved asks first (task editor, checklist editor, school dates). A lock does not ask and drops it, because nothing typed may stay readable and a lock must never wait — costs unsaved typing when the Mac is left for 15 minutes with an editor open.
- R13 Ruling: deleting a task that has notes, and `Start now` when the list in use has ticks, ask once — costs a click if wrong.
- Final fix wave: 28b729c..5021160, in re-review. Ruling: turning a weekly or monthly list off and on again keeps one begun just before the period — no ticks lost — costs nothing if wrong.
- Ruling: with no backup known and an error, Today says "The last backup did not work.", which is also true when the backup folder is only out of reach — costs nothing if wrong.

### Deferred and accepted

- Task A1: minor (deferred): what is typed in an open task editor and not saved is lost at a lock or on leaving Today. `.task label` rules in `base.css` have no user any more (joining session).
- Task A2: minor (deferred to the final fix wave): after a repeat is changed to a school-date rule, the 21 or 180 days of R8 are still counted from a list begun under the old rule, so the new rule's next date can be passed over.
- Task A2: minor (accepted): a repeat changed on the very day the new rule falls keeps the one in use at the save and replaces it at the next unlock.
- Task A3: minor (deferred to the final fix wave): a test that types on for longer than 800 ms while a save comes back.
- Task A5: minor (accepted): a clock set back a day can remind twice for one date.
- Task A4: complete (commits 6a8fd90..e4080b0). Minor (deferred to the final fix wave), all in data-summary.ts: "The data file is encrypted", not "The data"; the 12 months are those that have a backup; some recovery copies stay until removed by hand; one over-long line; whether the notification sentence still holds after A5's fix.
- Final review: minor (for J1): Checklists in the search box; a task's link on its row outside `Lab prep`, and for a prep task in `Top three`. Minor (for J2): item on the reminder should say to try again the next day.
- Minor (accepted): a list begun and then changed to a school-date rule on the same day still counts as that start; the screen says what will happen. Text left in `New task` or a date under `Make a task` is not asked about.
- Minor (parked): a repeat changed while the list is off, and then turned on, can count the old list as the new rule's start and pass over one date. Minor (parked): a school-date list begun early by hand, then turned off and on again, is replaced on its date. In both the screen says truly when it starts again, `Start now` works, and ticks stay under `Earlier`.

## Track B: unit folders, search, calculator

### Rulings

- R1 Ruling: `dilution` takes an optional fourth argument, the unit as printed after the stock number (`3%`, `3 M`) — the plan wants the unit in the line but tests it without — costs nothing if wrong.
- R2 Ruling: an amount that two decimals would show as 0 is refused with a sentence — "Weigh 0 g" is a wrong recipe — costs a sentence if wrong.
- R3 Ruling: a dilution also says that for an acid stock the water is measured first and the stock added to it. Its two lines, in the order the plan fixes, would otherwise contradict the acid warning — costs a sentence if wrong.
- R4 Ruling: a subfolder that is there but cannot be read is reported as such by the scan, and sync leaves what it knows about it alone — otherwise a permission problem looks like deleted files — costs nothing if wrong.
- R5 Ruling: a course renamed in Finder is followed like a unit, by its units and files — otherwise every unit in it loses its labs and tasks — costs nothing if wrong.
- R6 Ruling: a course has no missing mark in the tables. When its folder is gone its units are marked missing; a course with no units left and no folder is removed — nothing is lost with it.
- R7 Ruling: folders that macOS shows as one document (`.key .pages .numbers .rtfd`, and `.app`) are listed as one file — a Keynote deck must not appear as dozens of files — costs nothing if wrong.
- R8 Ruling: folder names are compared without regard to case as well as accents, because the Mac's disk does.
- R9 Ruling: a link or hidden file dropped by itself is named as refused; inside a dropped folder it is left out silently — she chose the one, not the other.
- R10 Ruling: a folder that contains the unit is refused, since copying it would never end.
- R11 Ruling: an amount that two decimals would put more than 5% off is refused as too small to measure, in place of R2's zero. In the one-group column only that amount is refused, not the recipe for all — costs a number if wrong.
- R12 Ruling: a folder is recognised by its files, not by its name alone. A unit or course follows the one folder that holds more than half of its files (path and size), if that is unambiguous both ways, also when another folder now has its old name. This goes past the plan's "holds the same files", because nothing is rescanned while the app is locked, so renumbered units and a rename plus an edit are ordinary — costs a wrong guess only when two folders share most files and one of them vanished.
- R13 Ruling: empty folders are followed only when renamed while the app was watching the same library folder — no files means no evidence — costs the links of an empty unit renamed while the app was closed.
- R14 Ruling: a partly unreadable new folder is not added while a vanished unit or course could still be it.
- R15 Ruling: a folder that keeps a unit's name loses it only if it holds files and most of them are not that unit's. So a unit that is split in Finder keeps its id and its labs — costs nothing if wrong.
- R16 Ruling: files that turn up in the folder of a unit that had none were moved there: that unit keeps its folder.
- R17 Ruling: B4 is built at the same time as B3, in a worktree of its own, because they share no file and the project owner asked for parallel work. B4 leaves `index.ts` alone; B5 wires it in.
- R18 Ruling: a unit folder moved into another course is followed by its files too, after the matching inside each course. Sorting inherited folders into courses is likely on the first day — costs nothing if wrong.
- R19 Ruling: a file that could not be read in time while it is not downloaded from iCloud is not remembered as by name only, or it would never be searched.
- Task B4: Ruling: the quick minors go into the same round (stored zip entries, stray quotes in HTML, superscript minus, slow patterns, a version in the cache).
- Task B3: Ruling: `added` counts what she dropped, a folder as one; `.webloc` and `.url` are shown in Finder, not opened, because they can point at a program; Quick Look may show any file, since it runs nothing — costs a line each if wrong.
- Task B2: parked — in one sync, One is renamed Two, the old Two moves to another course, and the new Two cannot be read: the old Two keeps the unreadable folder. Ruling: real, but three things must coincide within one sync.
- Task B4: parked — with dozens of files that hang while downloading, the reader restarts up to about 120 times in the first hour. Ruling: files never tried go first, so nothing is lost, and it takes a dead connection and many undownloaded files.
- R20 Ruling: a file not downloaded yet is not read before opening. One with an ordinary document extension is opened, and macOS downloads it; any other is shown in Finder.
- Task B5: Ruling: `library:search` also returns `more`, and a hit names its course, because units in two courses can share a name.
- R21 Ruling: macOS 13 hides files that iCloud has offloaded (`.name.icloud`), so they leave the list there. Not fixed: macOS 14 and later keep the real name. Asked of the joining session: say in `docs/install.md` that macOS 14 or later is needed for a library in iCloud — costs the kinds she set on a macOS 13 Mac if wrong.

### Deferred and accepted

- Task B1: minor (deferred): percent by weight has no upper limit; a tiny stock strength prints as `1e-7`; volumes of water and stock do not add up exactly for strong alcohol (the plan's wording).
- Task B2: the minors go into the same round, except swapped file names inside one unit (kind stays with the name; deferred).
- Task B4: minor (deferred): about 6 MB of memory for each file of 2 million characters while the app runs; ordinary files are far smaller.
- Task B2: minor (deferred): an empty course renamed while it cannot be read is added twice; a unit moved out of a course that cannot be read gets a new id.
- Task B3: review of ff51813..abbab93 found three Important: a very long "extension" freezes the app; a document package that fails halfway inside a dropped folder is left looking whole; a Finder alias passes as a document. Minors go into the same round, but leftovers of a crash and a hanging source disk stay as known limits.
- Task B2: complete (commits e569242..3201443, 1 parked). Known exception to R15: a unit whose folder cannot be read in the very sync in which a copy of it appears moves to the copy.
- Task B4: complete (commits 9e737d7..51e098e on track-b4, merged at 49164e4; 1 parked)
- Task B4: minor (deferred): a file that timed out several times and then gives a disk error keeps its long wait.
- Whole-track review, minors deferred: a file moved to another unit in Finder gets its kind guessed anew; `registerLibrary` is long; units of an old library are forgotten one by one. All other deferred items above were looked at again and may stay.
- Minor (deferred): a failed refresh is not retried if nothing more was expected; in a library without units a drop still says "Drop the files on a unit."

## Track C: labs

### Rulings

- PC1 Ruling: `findLabs` takes `owned: Set<string>` always and `onlyOwned?: boolean` — with the plan's signature `missing` could not be told while the switch is off — costs nothing if wrong.
- PC2 Ruling: C1's tests write rows in `lab_safety` themselves; C4 may move them to `confirmSafety` — costs nothing if wrong.
- PC3 Ruling: the editor leaves the unit picker out while units cannot be listed or there are none, and keeps the lab's unit as it is; J1 tries it with Track B — costs a small change at J1 if wrong.
- PC4 Ruling: if she writes steps of her own at the two open levels, the handout prints them, and still leaves room to plan — what she typed must not vanish silently — costs nothing if wrong.
- PC5 Ruling: editing a starter lab keeps its `source` and whether she has verified it; only the four safety steps reset — the plan names only those — costs one line if wrong.
- PC6 Ruling: deleting a lab asks first and says that its planned dates and prep tasks go too — there is no undo — costs nothing if wrong.
- Task C1: Ruling: three of the review's minors go into C2 as a commit of their own: `safetyReset` only when a confirmation was removed, plain decimals only in number fields, and a way to add a row in the middle of a list — a forgotten step 2 would mean retyping the rest — costs nothing if wrong.
- Task C1: Ruling: a lock drops unsaved edits in the lab editor, as it does everywhere since Milestone 0 — a lock must never wait for an answer — costs her the unsaved edit; for the joining session to weigh with the same deferred item of Milestone 0.
- Task C3: Ruling: amounts that are not `each` are shown rounded up to three digits (1,485 mL reads `1.49 L`), and the page and prep sheet say so — nobody weighs 1.485 L, and it is never too little — costs one function if wrong.
- Task C3: Ruling: two of the review's minors go into C4 as a commit of their own: say that amounts are rounded up, and tell two runs on one day apart — costs nothing if wrong.
- Task C3: Ruling: moving a run dates every open prep task anew, also one whose date she changed by hand — the plan says so — costs her a changed date if wrong.
- Task C4: Ruling: no named item is ever left out of a handout. One whose note starts with `For the teacher` is named, without an amount, under `Your teacher handles`, and the editor says so beside the note. The joining session is asked to start the notes of 12 starter materials that way — a field of its own in `labContentSchema` would be cleaner but changes the trial kit and the hand-off — costs a schema field later if wrong.
- Task C4: Ruling: a change to the text of the prep steps, or adding or removing one, resets the safety check too; a change of only the day does not — the prep sheet is behind the same check and tells her how to mix chemicals, and the plan's "other changes do not" did not weigh that — costs her five ticks after a small rewording if wrong.
- Task C4: Ruling: the teacher notes also list materials and equipment for one group — she needs them for the trial run, and the handout cannot print before it — costs nothing if wrong.
- Task C4: Ruling: the prep sheet keeps the days that were meant, also past ones, while the tasks move to today — the sheet shows how long before the lab each step belongs — costs a line if wrong.
- Task C5: Ruling: a line of hers that starts with `- ` is exported as a list item, not as `\-` — she and the starter labs write lists that way, and it reads better both as text and in a viewer — costs nothing if wrong.
- Ruling: one fix wave answers both reviews (`track-c-fix-brief.md`): all Important findings and the minors that make screen, paper and export agree — costs one round.
- Ruling: changed prep steps do not touch tasks that were already made; she is told to plan the run again — making them anew would overwrite tasks she changed — costs a later change if she finds it a nuisance.
- Ruling: the lab pages in the export start with a UTF-8 mark and their names stop at 100 bytes — so that they open right by double-click — costs nothing if wrong.
- Track review: unsaved lab edits are lost at a lock, a quit or when the window closes. Ruling: to be solved by keeping the unfinished edit in the encrypted data file, not by delaying the lock; it needs a table, so the joining session is asked for it — costs her the unsaved edit until then.
- Task C6: Ruling: `Leave without saving` still asks and then drops the edit — she has said that she does not want it — costs nothing if wrong.
- Task C6: Ruling: the lab page and the Labs list say that an unfinished edit is waiting — after an unlock she lands on Today and could print the old version unaware — costs two lines of text if wrong.
- Task C6: Ruling: what she types while a save is on its way becomes an unfinished edit of the saved lab, and its page says so — nothing typed is lost — costs nothing if wrong.

### Deferred and accepted

- Task C1: minor (deferred): closing the window or quitting with unsaved edits does not ask; the main-process part belongs to the joining session.
- Task C1: minor (deferred): `LabEditor.tsx` is long; its field layouts could have a file of their own.
- Task C2: minor (deferred): if the equipment list cannot be read while `Only labs I have the equipment for` is on, the list says that no lab fits, under the error.
- Task C2: minor (deferred): `toText` in `draft.ts` stops at 20 decimal places.
- Task C3: minor (deferred): past runs stay in the list, oldest first; `PlanRun.tsx` holds five components; the size limits are checked in the channel's schema only.
- Task C4: minor (deferred): a tick carries no mark of which version of the lab she saw. With one window there is no way to reach this today. Before Claude drafts can change a lab under an open page (Milestone 3): `labs:get` gives a fingerprint of the content, and `labs:confirmSafety` and `labs:setVerified` refuse another one.
- Task C4: minor (deferred): if `labs:safetySteps` fails, the panel names only part of what is left; the buttons stay off.
- minor (deferred): a blank hazard, step or equipment row resets the safety check; `Before you print` stands above the lab's text; Escape closes the Move form but not the Plan form; the unit's name is not on a lab's exported page; past runs will want hiding within a school year.
- minor (deferred): one damaged lab stops the Labs list and the equipment list, though no longer the export; moving a run too close puts tasks on today without saying so; an indent on the very first line of a text is not kept.
- Task C6: minor (deferred): within one round trip after a save, leaving or taking text back can leave an unfinished edit that she did not want; it is shown, and she can discard it. A change that saving would trim anyway can also be offered as unfinished.
- Task C6: minor (deferred): if units cannot be listed and the unit she picked is gone, she has to wait for the list before she can save; her edit stays.

## After the merge

- The Mac run on `main` at 5285134 failed one test of 202: the search box, asked for in the very moment it closed, did not open again. A true race in the app, made to fail each time by a new test, and fixed.
- 2027-01-02: School setup gains three questions, 17 in all: courses and class sizes, whether grades may go in email, and the school's email program. Ruling: grades in email is a question of its own, not a longer `family-contact`, because someone who has answered that one already would not see that it changed — costs one more field. No new data version: answers are stored by key.
