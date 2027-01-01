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

