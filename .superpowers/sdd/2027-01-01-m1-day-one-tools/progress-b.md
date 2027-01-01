# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m1-day-one-tools.md — Track B (B1-B5)

Spec: docs/superpowers/specs/2027-01-01-teachers-helper-design.md (read). Branch: `claude/project-thread-8tnv0x`, made from `m1-day-one-tools` at 0dff59e.

## Pre-flight scan

| Tasks | Produced against consumed | Found |
|---|---|---|
| B1, B2-B5 | No shared file | Independent |
| B2, B3 | `library/index.ts`, `UnitScreen.tsx`; `materialPath` needs the folder names B2 stores | Agree |
| B2, B4 | Material id, path, size and time are what `LibraryIndex.update` takes | Agree; the key is the material id |
| B2, B5 | The index gets the file list after every sync | B2 leaves one place where a sync ends |
| B3, B4 | Temporary copies are hidden, and hidden files are never scanned | Agree |
| B3, B5 | Open and preview from a unit row and from a search result | B5 uses B3's channels |
| B4, B5 | `search`, `remaining`, `stop` | Agree |

| Task | Its text against itself | Found |
|---|---|---|
| B1 | Sums worked by hand: 2200, 1100, 19.8, 1540, 128.57 | Agree; R1-R3 |
| B2 | `Found` against unreadable subfolders, renamed courses, Mac document packages | R4-R8 |
| B3 | `refused` against "links and hidden files are left out" | R9, R10 |
| B4 | Fake process and limits | Agree |
| B5 | Scenario against B2-B4 | Agree |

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

## Tasks

- Task B1: review of 5a58bba..e569242 found two Important: percent by volume has no acid order (R3 covers only dilutions), and two decimals make very small amounts badly wrong.
- R11 Ruling: an amount that two decimals would put more than 5% off is refused as too small to measure, in place of R2's zero. In the one-group column only that amount is refused, not the recipe for all — costs a number if wrong.
- Task B1: minor (into the same round): `0x10` is read as 16.
- Task B1: minor (deferred): percent by weight has no upper limit; a tiny stock strength prints as `1e-7`; volumes of water and stock do not add up exactly for strong alcohol (the plan's wording).
- Task B2: review of e569242..bd71aac found three Important, all in what counts as the same course or unit: empty folders taken over by unrelated ones; a partly unreadable folder breaks a rename for good; shifted or swapped names (Unit 3 to Unit 4, 4 to 5) leave labs on the wrong unit (plan-mandated).
- R12 Ruling: a folder is recognised by its files, not by its name alone. A unit or course follows the one folder that holds more than half of its files (path and size), if that is unambiguous both ways, also when another folder now has its old name. This goes past the plan's "holds the same files", because nothing is rescanned while the app is locked, so renumbered units and a rename plus an edit are ordinary — costs a wrong guess only when two folders share most files and one of them vanished.
- R13 Ruling: empty folders are followed only when renamed while the app was watching the same library folder — no files means no evidence — costs the links of an empty unit renamed while the app was closed.
- R14 Ruling: a partly unreadable new folder is not added while a vanished unit or course could still be it.
- Task B2: the minors go into the same round, except swapped file names inside one unit (kind stays with the name; deferred).
- Task B1: fix round 1/5 (3 addressed, 0 open; commit 823d7c3)
- Task B1: complete (commits 5a58bba..823d7c3, review clean)
- R15 Ruling: a folder that keeps a unit's name loses it only if it holds files and most of them are not that unit's. So a unit that is split in Finder keeps its id and its labs — costs nothing if wrong.
- R16 Ruling: files that turn up in the folder of a unit that had none were moved there: that unit keeps its folder.
- R17 Ruling: B4 is built at the same time as B3, in a worktree of its own, because they share no file and the project owner asked for parallel work. B4 leaves `index.ts` alone; B5 wires it in.
- R18 Ruling: a unit folder moved into another course is followed by its files too, after the matching inside each course. Sorting inherited folders into courses is likely on the first day — costs nothing if wrong.
- R19 Ruling: a file that could not be read in time while it is not downloaded from iCloud is not remembered as by name only, or it would never be searched.
- Task B4: review of 9e737d7..0d15595 (branch track-b4) found two Important: an end of the worker while it loads kept text wipes that text; snippets of many very long files take longer than a search may wait.
- Task B4: Ruling: the quick minors go into the same round (stored zip entries, stray quotes in HTML, superscript minus, slow patterns, a version in the cache).
- Task B4: minor (deferred): about 6 MB of memory for each file of 2 million characters while the app runs; ordinary files are far smaller.
- Task B2: known limits: a unit that leaves a course while another takes its exact name there in the same sync is not followed; nothing has run on a Mac.
- Task B2: fix round 1/5 (9 addressed, 1 open — names that shift onto a folder that cannot be read at that moment cut a unit off; commits 823d7c3..f93ec52)
- Task B2: minor (deferred): an empty course renamed while it cannot be read is added twice; a unit moved out of a course that cannot be read gets a new id.
- Task B3: Ruling: `added` counts what she dropped, a folder as one; `.webloc` and `.url` are shown in Finder, not opened, because they can point at a program; Quick Look may show any file, since it runs nothing — costs a line each if wrong.
- Task B3: known limits: a crash during a copy leaves a hidden file that is never listed; a source disk that hangs holds up later drops until a restart; for the Mac checklist: Quick Look, drags from Finder, choosing a folder-type `.key` with Add files.
- Task B2: parked — in one sync, One is renamed Two, the old Two moves to another course, and the new Two cannot be read: the old Two keeps the unreadable folder. Ruling: real, but three things must coincide within one sync.
- Task B3: review of ff51813..abbab93 found three Important: a very long "extension" freezes the app; a document package that fails halfway inside a dropped folder is left looking whole; a Finder alias passes as a document. Minors go into the same round, but leftovers of a crash and a hanging source disk stay as known limits.
- Task B4: fix round 1/5 (8 addressed, 1 new — files that hang while downloading are retried before files never tried; commits 0d15595..ad2fc07)
- Task B2: fix round 2/5 (1 addressed, 0 open; commit 3201443)
- Task B2: complete (commits e569242..3201443, 1 parked). Known exception to R15: a unit whose folder cannot be read in the very sync in which a copy of it appears moves to the copy.
- Task B3: fix round 1/5 done in ef4275f. For the Mac checklist: adding a file that is locked in Finder (steps in the report: lock a PDF, drop it on a unit, look for a leftover `.adding-` file).
- Task B4: fix round 2/5 done on track-b4, merged here.
- Task B4: parked — with dozens of files that hang while downloading, the reader restarts up to about 120 times in the first hour. Ruling: files never tried go first, so nothing is lost, and it takes a dead connection and many undownloaded files.
- Task B3: fix round 1/5 (8 addressed, 1 new — looking inside a file that is still in iCloud holds a file thread, and four of them stop all saving)
- R20 Ruling: a file not downloaded yet is not read before opening. One with an ordinary document extension is opened, and macOS downloads it; any other is shown in Finder.
- Task B4: complete (commits 9e737d7..51e098e on track-b4, merged at 49164e4; 1 parked)
- Task B4: minor (deferred): a file that timed out several times and then gives a disk error keeps its long wait.
- Task B5: Ruling: `library:search` also returns `more`, and a hit names its course, because units in two courses can share a name.
- Task B5: review of e8efb84..592dfc5 found two Important, both because the index does not say when it has not really searched: results vanish for a moment while a big file is read, and "No files found" is shown when the reader is down or files could not be read. The minors go into the same round.
- Task B3: fix round 2/5 (2 addressed, 0 open; commit 0860e38)
- Task B3: complete (commits ff51813..0860e38, review clean)
- Task B5: fix round 1/5 done in e0eb778.
- Task B5: fix round 1/5 (7 addressed, 1 open — the search keeps asking without end if the first look at the disk never ends, or if every search fails)
- Milestone branch merged in at 00175bc: lint, types, 971 unit tests and 50 end-to-end tests passed.
- Whole-track review of 00175bc: nothing Critical, five Important. One fix wave, which also takes the open point of B5 and the quick minors.
- R21 Ruling: macOS 13 hides files that iCloud has offloaded (`.name.icloud`), so they leave the list there. Not fixed: macOS 14 and later keep the real name. Asked of the joining session: say in `docs/install.md` that macOS 14 or later is needed for a library in iCloud — costs the kinds she set on a macOS 13 Mac if wrong.
- Whole-track review, minors deferred: a file moved to another unit in Finder gets its kind guessed anew; `registerLibrary` is long; units of an old library are forgotten one by one. All other deferred items above were looked at again and may stay.
- Final fix wave 3847a0e: re-review clean (9 addressed, 0 open). Task B5: complete (commits e8efb84..3847a0e).
- Minor (deferred): a failed refresh is not retried if nothing more was expected; in a library without units a drop still says "Drop the files on a unit."
- Milestone branch merged in again at edaadaf: lint and types clean, 1104 unit tests and 86 end-to-end tests (library, calculator, teaching, shell, today, labs) passed. The packaged app was last run at 592dfc5, before the fix waves, so J1's packaged run matters.
- For J2, Mac checklist: refuse the Documents question and read the screen; drop files from Finder on a unit in the list; choose a folder-type `.key` with Add files; add a file that is locked in Finder; open a file that is still in iCloud; rename and renumber units in Finder while the app is locked. `docs/install.md`: macOS 14 or later if the library is in iCloud (R21).
- For the joining session: the unit menus in Today and Labs do not mark missing units.
- The branch `claude/project-thread-8tnv0x-b4` was pushed to keep B4 safe while it was built on its own. It should not have been, since this track has one branch. Everything on it (ad2fc07) is merged here, so the project owner can delete it.

Track B: complete, ready to join.
- After the join: some library unit tests failed now and then on a busy machine. All were faults of the tests, and each was reproduced first: two requests whose order was left to chance; a stopped clock turned while the stand-in process was still starting; time limits of 50 ms, 1 s and 5 s; a stand-in process that went on writing after its end, beside the next one; scans counted while the watch could add one. After the fixes, 30 runs of the four files with six at a time passed, and so did the whole suite.
- Known from this: if the reader is ended in the middle of noting a file, that note can be lost. The file is then read once more at the next start.
