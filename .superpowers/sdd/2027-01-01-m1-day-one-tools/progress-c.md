# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m1-day-one-tools.md

Spec: docs/superpowers/specs/2027-01-01-teachers-helper-design.md (read). This file covers Track C, Labs (C1-C5).
Branch: `claude/project-thread-63wskd`, from `m1-day-one-tools` at 0dff59e. Before any change: lint, type check and 421 unit tests pass.

## Pre-flight scan

| Tasks | Produced against consumed | Found |
|---|---|---|
| C1, C2 | `LabSummary` has periods, cost and equipment names for `findLabs` | Agree |
| C1, C3 | Lab tables, `LabRun`, `getLab().runs` | Agree |
| C1, C4 | `getLab().safety`; C1's test confirms steps before `confirmSafety` exists | PC2 |
| C1, C5 | `Lab` for `labMarkdown` | Agree |
| C1, Track B | The unit picker needs `library:get`, which only Track B answers | PC3 |
| C3, C4 | `scaleMaterials`, `equipmentFor`, `LabRun` for the prep sheet | Agree |
| C2, C3, C4 | `Labs.tsx`, `LabPage.tsx`, `features/labs/index.ts`, `style.css` | Run in order, so no conflict |
| C5, Track B | File names made safe twice | On purpose; J1 makes it one |
| C1 itself | Reset rule, tests and text | Agree |
| C2 itself | `missing` needs what she owns also when `onlyOwned` is off | PC1 |
| C3 itself | Sums in the tests worked by hand | Agree |
| C4 itself | Handout levels against the starter labs: none has steps at the two open levels | PC4 |
| C5 itself | `exportAll` keeps its signature; the folder is new | Agree |

### Rulings

- PC1 Ruling: `findLabs` takes `owned: Set<string>` always and `onlyOwned?: boolean` — with the plan's signature `missing` could not be told while the switch is off — costs nothing if wrong.
- PC2 Ruling: C1's tests write rows in `lab_safety` themselves; C4 may move them to `confirmSafety` — costs nothing if wrong.
- PC3 Ruling: the editor leaves the unit picker out while units cannot be listed or there are none, and keeps the lab's unit as it is; J1 tries it with Track B — costs a small change at J1 if wrong.
- PC4 Ruling: if she writes steps of her own at the two open levels, the handout prints them, and still leaves room to plan — what she typed must not vanish silently — costs nothing if wrong.
- PC5 Ruling: editing a starter lab keeps its `source` and whether she has verified it; only the four safety steps reset — the plan names only those — costs one line if wrong.
- PC6 Ruling: deleting a lab asks first and says that its planned dates and prep tasks go too — there is no undo — costs nothing if wrong.

## Tasks

- Task C1: complete (commits b0482eb..14bb2ec, review clean)
- Task C1: Ruling: three of the review's minors go into C2 as a commit of their own: `safetyReset` only when a confirmation was removed, plain decimals only in number fields, and a way to add a row in the middle of a list — a forgotten step 2 would mean retyping the rest — costs nothing if wrong.
- Task C1: Ruling: a lock drops unsaved edits in the lab editor, as it does everywhere since Milestone 0 — a lock must never wait for an answer — costs her the unsaved edit; for the joining session to weigh with the same deferred item of Milestone 0.
- Task C1: minor (deferred): closing the window or quitting with unsaved edits does not ask; the main-process part belongs to the joining session.
- Task C1: minor (deferred): `LabEditor.tsx` is long; its field layouts could have a file of their own.
- For J1: try the unit picker and the unit name on the lab page with Track B's `library:get`; its "no handler" line in the log must be gone.
- For C4: replace the stand-in in `e2e/labs.spec.ts` for the "starts over" sentence with real confirmations; move the reading step out of `LabPage.tsx`.
- Task C2: complete (commits 779d286..d8cbf7a, review clean)
- Task C2: minor (deferred): if the equipment list cannot be read while `Only labs I have the equipment for` is on, the list says that no lab fits, under the error.
- Task C2: minor (deferred): `toText` in `draft.ts` stops at 20 decimal places.
- For J1: try the unit filter with units from Track B.
- Task C3: complete (commits 9b5ffd5..ced12ff, review clean; 213,150 amounts compared with exact sums, none wrong)
- Task C3: Ruling: amounts that are not `each` are shown rounded up to three digits (1,485 mL reads `1.49 L`), and the page and prep sheet say so — nobody weighs 1.485 L, and it is never too little — costs one function if wrong.
- Task C3: Ruling: two of the review's minors go into C4 as a commit of their own: say that amounts are rounded up, and tell two runs on one day apart — costs nothing if wrong.
- Task C3: Ruling: moving a run dates every open prep task anew, also one whose date she changed by hand — the plan says so — costs her a changed date if wrong.
- Task C3: minor (deferred): past runs stay in the list, oldest first; `PlanRun.tsx` holds five components; the size limits are checked in the channel's schema only.
- For J1: after planning, the page says the prep tasks are on Today. Check with Track A that one due weeks ahead can be found there, or change the sentence.
- Task C4: review of 16c7545..787f8dc: no way past the print gate found. Two Important: an item vanishes from the handout if its note starts with `For the teacher`; the enzyme handout lists dry yeast for each group although its precaution leaves that to the teacher.
- Task C4: Ruling: no named item is ever left out of a handout. One whose note starts with `For the teacher` is named, without an amount, under `Your teacher handles`, and the editor says so beside the note. The joining session is asked to start the notes of 12 starter materials that way — a field of its own in `labContentSchema` would be cleaner but changes the trial kit and the hand-off — costs a schema field later if wrong.
- Task C4: Ruling: a change to the text of the prep steps, or adding or removing one, resets the safety check too; a change of only the day does not — the prep sheet is behind the same check and tells her how to mix chemicals, and the plan's "other changes do not" did not weigh that — costs her five ticks after a small rewording if wrong.
- Task C4: Ruling: the teacher notes also list materials and equipment for one group — she needs them for the trial run, and the handout cannot print before it — costs nothing if wrong.
- Task C4: Ruling: the prep sheet keeps the days that were meant, also past ones, while the tasks move to today — the sheet shows how long before the lab each step belongs — costs a line if wrong.
- Task C4: minor (deferred): a tick carries no mark of which version of the lab she saw. With one window there is no way to reach this today. Before Claude drafts can change a lab under an open page (Milestone 3): `labs:get` gives a fingerprint of the content, and `labs:confirmSafety` and `labs:setVerified` refuse another one.
- Task C4: minor (deferred): if `labs:safetySteps` fails, the panel names only part of what is left; the buttons stay off.
- For J2: the real print and save windows need a Mac.
- Task C4: fix round 1/5 (6 addressed, 0 open; commit 1be3490). The milestone branch is merged in with the changed notes of 15 starter materials.
- Task C4: complete (commits 16c7545..1be3490, review clean)
- Task C4: minor (for the track's review): equipment with a count but no name or note is left out of the prep sheet and the teacher notes, while a material prints as `No name yet`.
- Task C4: starter labs are added only once, so a data file made before the notes changed keeps the old ones (the Windows test copy).
- Task C5: Ruling: a line of hers that starts with `- ` is exported as a list item, not as `\-` — she and the starter labs write lists that way, and it reads better both as text and in a viewer — costs nothing if wrong.
- Task C5: review of 367ce40..3163ba3: two Important (titles with `ẞ` and `ss` can make the export fail; one unreadable lab stops the whole export).
- Track review at a43d1c7: ready to join, with fixes. No way past the print gate, nothing Critical. Important: after prep steps are edited, Today and the prep sheet disagree without a word.
- Ruling: one fix wave answers both reviews (`track-c-fix-brief.md`): all Important findings and the minors that make screen, paper and export agree — costs one round.
- Ruling: changed prep steps do not touch tasks that were already made; she is told to plan the run again — making them anew would overwrite tasks she changed — costs a later change if she finds it a nuisance.
- Ruling: the lab pages in the export start with a UTF-8 mark and their names stop at 100 bytes — so that they open right by double-click — costs nothing if wrong.
- Track review: unsaved lab edits are lost at a lock, a quit or when the window closes. Ruling: to be solved by keeping the unfinished edit in the encrypted data file, not by delaying the lock; it needs a table, so the joining session is asked for it — costs her the unsaved edit until then.
- minor (deferred): a blank hazard, step or equipment row resets the safety check; `Before you print` stands above the lab's text; Escape closes the Move form but not the Plan form; the unit's name is not on a lab's exported page; past runs will want hiding within a school year.
- For the joining session: masking tape is `per: section` in the starter labs, so five sections ask for 6 rolls; `per: run` is probably meant.
- Fix wave: complete (commits e340ef3, 5204d5b; scoped re-review clean: all 14 points addressed, none open)
- Task C5: complete (commits 367ce40..5204d5b)
- minor (deferred): one damaged lab stops the Labs list and the equipment list, though no longer the export; moving a run too close puts tasks on today without saying so; an indent on the very first line of a text is not kept.
- Track C is ready to join.
- Track C joined at a806d4d. The joining session added migration 3 (`draft`) and asked for the lab side of keeping an unfinished edit: task C6.
- Task C6: Ruling: `Leave without saving` still asks and then drops the edit — she has said that she does not want it — costs nothing if wrong.
- Task C6: Ruling: the lab page and the Labs list say that an unfinished edit is waiting — after an unlock she lands on Today and could print the old version unaware — costs two lines of text if wrong.
- Task C6: fix round 1/5 (4 addressed, 0 open; commits 6b2fbbc..2dfda37)
- Task C6: complete (commits 3fdeaa2..2dfda37, review clean)
- Task C6: Ruling: what she types while a save is on its way becomes an unfinished edit of the saved lab, and its page says so — nothing typed is lost — costs nothing if wrong.
- Task C6: minor (deferred): within one round trip after a save, leaving or taking text back can leave an unfinished edit that she did not want; it is shown, and she can discard it. A change that saving would trim anyway can also be offered as unfinished.
- Task C6: minor (deferred): if units cannot be listed and the unit she picked is gone, she has to wait for the list before she can save; her edit stays.
