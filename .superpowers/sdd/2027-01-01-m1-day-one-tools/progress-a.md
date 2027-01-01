# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m1-day-one-tools.md

Track A only: A1 to A5. Spec: docs/superpowers/specs/2027-01-01-teachers-helper-design.md (read).
Branch: `claude/project-thread-2jpna3`, from `m1-day-one-tools` at 0dff59e. The joining session merges it; this track never pushes to `m1-day-one-tools`.

## Pre-flight scan

| Tasks | Produced against consumed | Found |
|---|---|---|
| A1, A2 | `today:get` lists checklists; A2 makes them. Tables exist since F1 | Agree. Nothing else leads to the checklists screen: R2 |
| A1, A3 | `school` count; A3 stores the answers | Agree |
| A1, A5 | Both look at what is due; A5 counts only that day, not overdue | On purpose |
| A2, A5 | `latestStart` is used for checklists starting on a day | Agree; R7 |
| A3, A4 | Both edit `SchoolSetup.tsx`, in order | Agree |
| A1, B, C | The editor picks a unit or lab through `library:get` and `labs:list`, which are not answered on this branch | R3 |
| A4, B4 | The summary describes the index, which is not encrypted | R6 |
| A1 itself | "Keep Milestone 0's tests" against "Done is closed until clicked" | R1 |
| A2 itself | Dates in the tests worked by hand, agree. Turning on twice, and deleting with one open, are not covered: R4, R5 |
| A3 itself | Saving before a lock: pressing Lock or opening the search box takes focus from the field, which saves first | Agree |
| A4 itself | Claims against the code's constants | Agree |
| A5 itself | The held dates must include what was added just before a lock | R7 |

### Rulings

- R1 Ruling: a ticked task goes to `Done`, which stays closed, and focus goes to the button that opens it. Tests in `today.spec.ts`, `persistence.spec.ts` and `smoke.spec.ts` that look for a ticked task open `Done` first, and check no less. The last two files are in nobody's row, so the joining session is told — costs a small change to one screen if wrong.
- R2 Ruling: the `Checklists` section on Today is always shown, with a link to the checklists screen — otherwise nothing leads there — costs one line if wrong.
- R3 Ruling: a list of units or labs that cannot be had is left out of the editor's choices, and the link the task has now is always among them, so that saving never clears it — costs nothing after the join.
- R4 Ruling: a start must also not be before `active_since` when there is an earlier one, so that time spent turned off starts nothing. Turning a weekly or monthly checklist on starts one only if none is open from the current period, so that off and on again loses no ticks — costs one condition if wrong.
- R5 Ruling: deleting a template closes the checklist that is open from it — nothing else could ever close it — costs nothing if wrong, the items stay in the data.
- R6 Ruling: the summary says plainly what is not encrypted: teaching files, the index of them, settings and exports — costs one sentence if wrong.
- R7 Ruling: for the reminder, a checklist counts on a day if one that started that day has something left, or one would start that day. The held dates are brought up to date at every change, not only at a lock — costs nothing if wrong.

## Tasks

- Task A1: built (0dff59e..75906bd), in review. Asked the joining session: `backups.status().lastOkAt` is only known after a backup in the same run, so Today can warn wrongly after a restart.
- Task A1: minor (deferred): what is typed in an open task editor and not saved is lost at a lock or on leaving Today. `.task label` rules in `base.css` have no user any more (joining session).
- Task A1: review of 0dff59e..75906bd: two Important. Ruling: the wrong backup warning is for the joining session and blocks the join, not A2 — costs nothing if wrong. Ruling: the three small ones in Track A's files go into the same round.
- Task A1: fix round 1/5 (4 addressed, 0 open; commits 75906bd..48aee62)
- Task A1: complete (commits 0dff59e..48aee62, review clean)
- Task A1: `lastOkAt` put right by the joining session in 3419bc7. Ruling: with neither a last backup nor an error, the check at unlock has not ended, so Today does not warn yet — costs nothing if wrong, since a failed backup sets the error.
- Task A2: built (48aee62..3c00779), in review. `e2e/shell.spec.ts:66` (search box by keyboard, not a Track A file) failed once and then passed 12 of 12.
- Task A2: review of 48aee62..3c00779: two Important.
- R8 Ruling: a corrected date must not take ticks out of use. A start that comes from a school date counts as the same one, and starts nothing, when it is 21 days or less (grading period) or 180 days or less (start and end of year) after the newest one's `started_on`. This also keeps one she began early with `Start now` — a real second start that close would need `Start now` — costs two numbers if wrong.
- R9 Ruling: turning a checklist on, or changing its repeat while it is on, starts it at once if it is due by the same rule that the next unlock uses — otherwise the screen says something untrue — costs nothing if wrong.
- Task A2: Ruling: the four small findings go into the same round, and with them the backup warning that must not flash right after an unlock (see A1).
- R9, second part replaced. Ruling: a changed repeat counts from today (`active_since` becomes today). With one in use, that one stays, as the plan says, until the new rule's next date. With none in use, it is as if the checklist were just turned on — costs nothing if wrong.
- Accepted under R8: an end-of-year list begun by hand less than 180 days early does not start again by itself on its date. She has it open already.
- Task A2: fix rounds 1 and 2/5 (7 addressed, 0 open; commits fb39ecd..982e3d4)
- Task A2: complete (commits 48aee62..982e3d4, review clean)
- Task A2: minor (deferred to the final fix wave): after a repeat is changed to a school-date rule, the 21 or 180 days of R8 are still counted from a list begun under the old rule, so the new rule's next date can be passed over.
- Task A2: minor (accepted): a repeat changed on the very day the new rule falls keeps the one in use at the save and replaces it at the next unlock.
- Task A3: built (982e3d4..6a8fd90), in review. A lock from the menu can lose at most the last 800 ms of typing.
- Task A3: complete (commits 982e3d4..6a8fd90, review clean). Quitting, like a lock from the menu, can lose at most the last 800 ms of typing.
- Task A3: Ruling (for the final fix wave): text whose save was refused is dropped at a lock, not kept in the window — after a restore it could overwrite the restored answer, and a lock should leave nothing typed behind — costs an over-long answer at a lock if wrong.
- Task A3: minor (deferred to the final fix wave): a test that types on for longer than 800 ms while a save comes back.
- Task A4: built (6a8fd90..a84e3ef), in review. It describes the search index, the library and the reminder, so J1 must check it if any is cut. Milestone 3 must restate what the Claude hand-off sends.
- Commits name the model that wrote them.
- Task A4: review of 6a8fd90..a84e3ef: one Important, partly plan-mandated. Ruling: the spec decides ("exactly what the Claude hand-off sends"), so the page says that Claude is an online service, that this version sends it nothing, and what a later one is planned to put in a request, and it promises only that the app puts no student records in — costs a sentence if wrong. The smaller wording findings go into the same round, except the address of the source code, which the owner may not want on paper given to a school.
- Task A4: for J2's Mac checklist: is the summary one page when printed on the Mac?
- Task A5: built (a84e3ef..8c6ea8f), in review. Ruling: a Mac that slept all night through the time reminds when it is opened that day, and never for a day that is over — costs one condition if wrong.
- Task A5: for J2's Mac checklist: the real notification, its click, and whether an unsigned build may notify.
- Task A5: review of a84e3ef..8c6ea8f: two Important. Ruling: a lock takes back the notification with a title in it, since while locked only the generic line may show; Today shows the same after the unlock — costs a missed notification if wrong. The cost of working out the held dates and the unsupported branch go into the same round.
- Task A5: minor (accepted): a clock set back a day can remind twice for one date.
- Task A4: fix round 1/5 (Important addressed; commits 8c6ea8f..e4080b0)
- Task A4: complete (commits 6a8fd90..e4080b0). Minor (deferred to the final fix wave), all in data-summary.ts: "The data file is encrypted", not "The data"; the 12 months are those that have a backup; some recovery copies stay until removed by hand; one over-long line; whether the notification sentence still holds after A5's fix.
- Task A5: fix round 1/5 (6 addressed; commits e4080b0..f6a357b), being checked with the whole track. Held dates: 18 ms to 2 ms on small data, 279 ms to 15 ms on very large. Ruling: no index on `checklist_item` — 15 ms only with years of lists — costs one migration later if wrong.
- Task A5: for J2's Mac checklist: does a lock take the notification out of Notification Center?
- Task A5: complete (commits a84e3ef..8c6ea8f and e4080b0..f6a357b, review clean)
- Final review of 74bbe6c..1f050ff: nothing Critical, six Important. One fix wave.
- R10 Ruling: R8 holds for weekly lists too, with 3 days, and for monthly ones, with 7: a list begun on a Friday or Sunday is the one for Monday, and keeps its ticks. The days are counted only from a list begun since `active_since`, which also settles the deferred line under A2. The screen shows when a list in use starts again — a Friday list turned on that Wednesday is the one for that Friday — costs two numbers if wrong.
- R11 Ruling: a prep task shows the weekday only from today to six days ahead, otherwise its date, and says when it is overdue, though the plan names only the weekday — costs nothing if wrong.
- R12 Ruling: leaving a screen with something typed and not saved asks first (task editor, checklist editor, school dates). A lock does not ask and drops it, because nothing typed may stay readable and a lock must never wait — costs unsaved typing when the Mac is left for 15 minutes with an editor open.
- R13 Ruling: deleting a task that has notes, and `Start now` when the list in use has ticks, ask once — costs a click if wrong.
- A year such as 0027, typed as "27", passes for a real date. `isRealDate` and `repos/tasks.ts` belong to the joining session, which is asked.
- Final review: minor (for J1): Checklists in the search box; a task's link on its row outside `Lab prep`, and for a prep task in `Top three`. Minor (for J2): item on the reminder should say to try again the next day.
- Final fix wave: 28b729c..5021160, in re-review. Ruling: turning a weekly or monthly list off and on again keeps one begun just before the period — no ticks lost — costs nothing if wrong.
- For J1: `features/labs/Question.tsx` is now used by `features/today` too and could move to `components`.
- Minor (accepted): a list begun and then changed to a school-date rule on the same day still counts as that start; the screen says what will happen. Text left in `New task` or a date under `Make a task` is not asked about.
- Final fix wave: re-review of 3dcb94e..5021160: all findings addressed, nothing new above minor. Complete.
- School dates got the year hint (4e14f2a). On the merged state: 714 unit and 144 end-to-end tests passed.
- Ruling: with no backup known and an error, Today says "The last backup did not work.", which is also true when the backup folder is only out of reach — costs nothing if wrong.
- Minor (parked): a repeat changed while the list is off, and then turned on, can count the old list as the new rule's start and pass over one date. Minor (parked): a school-date list begun early by hand, then turned off and on again, is replaced on its date. In both the screen says truly when it starts again, `Start now` works, and ticks stay under `Earlier`.
- Track A is ready to join.
