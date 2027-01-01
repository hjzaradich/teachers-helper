# Teacher's Helper: build plan for the Now list

Design: `docs/superpowers/specs/2027-01-01-teachers-helper-design.md`

This is the overview. Each milestone has its own step-by-step plan in this folder. The plan for Milestone 0 is written (`2027-01-01-m0-installable-shell.md`). The plans for Milestones 1 to 3 get written as the milestone before each one lands, because each builds on names and files the previous one settles, and on what the teacher reports from her Mac.

## How the work is split

Four milestones. Each one ends with a build the teacher can install and a short checklist of things only her Mac can confirm.

| Milestone | What she gets | Done when |
|---|---|---|
| **0. An app that installs** | Encrypted data file, passcode and recovery code, lock, backups, restore, export, a minimal task list | She installs it, sets a passcode, quits, reopens, and her test task is still there |
| **1. Day-one tools** | Today, repeating checklists, school setup checklist, data-handling summary, unit folders with search inside files, lab kit | She files inherited materials and finds one by a phrase inside it; plans the enzyme lab and sees its prep on Today; cannot print the handout until the safety check is done |
| **2. Students, on a practice class** | Practice class, seating chart, quick capture, timeline, search, rubric scoring, comment bank, what came up, feedback slips, conference sheet, class view | She scores a lab report, sees it on a student's timeline, sees what came up for the class, prints an approved conference sheet |
| **3. Claude hand-off** | Ask Claude on units, labs and rubrics; the skill; drafts inbox; five job types | She asks for an enzyme lab, runs the skill in her own Claude account, and approves the draft into her lab kit |

## Order, and why

1. **Install first.** The biggest unknown is whether an unsigned app opens on a Mac nobody on the building side can see. Milestone 0 sends her an empty shell early, before anything depends on it.
2. **Day-one tools second.** They need no student data and no school facts, so they are useful from her first day.
3. **Students third.** This is the core loop from the planning document, proven on made-up students.
4. **Claude hand-off last, but tried early.** Milestone 1 includes a small trial kit (the skill plus one sample request) so she can try it in her own account in the first week. If her account cannot run it as designed, Milestone 3 is adjusted before it is built.

## Settled before building

- The code is in a public GitHub repository. GitHub's Mac build machines are free for public repositories, and she can download each build from the Releases page without an account. Nothing private is ever in the repository; her data never goes there.
- The project owner publishes each build by creating a release in GitHub. Build sessions cannot create tags or releases.
- Her Mac is her own and she can install apps on it. Its model is not known, so both chip types are built.
- The build is run subagent-driven. `CLAUDE.md` holds the standing rules and `docs/handoff.md` holds the status and the hand-over steps.
- The project owner passes her each download link and install page, and brings back her checklist answers.

## Milestone 0: an app that installs

Step-by-step plan: `2027-01-01-m0-installable-shell.md`

1. Skeleton that launches under test
2. Build pipeline, packaged smoke test, and install page (**first build goes to the teacher here, as a pre-release**)
3. Lockdown: no network, safe links
4. Encryption: envelope, recovery code, key file
5. Database and migrations
6. Saving: atomic write, save scheduler, snapshots
7. Vault: create, unlock, lock, recover
8. Bridge to the windows, first run and unlock screens
9. Tasks and a minimal Today
10. Shell: sidebar, search box, menus, menu bar item
11. Auto-lock
12. Backups and restore
13. Export everything
14. Settings screen
15. Mac checklist and version 0.1.0 (the release is cut after the final review)

## Milestone 1: day-one tools

1. Tasks with stars, due dates and links; the Today screen
2. Repeating checklists with starter templates
3. School setup checklist
4. Printing (PDF rendering and the print dialog) and the data-handling summary
5. Library: courses and units mapped to folders, rescan, add by drag
6. Library: text extraction, search index, search screen, Quick Look
7. Lab records, lab page, the nine starter labs
8. Lab finder and equipment list
9. Plan a run: scaling, dated prep tasks, prep sheet
10. Solution calculator
11. Safety check, print gate, handouts at three inquiry levels
12. Reminders
13. Hand-off trial kit: the skill and one sample request for her to try in Claude
14. Release 0.2.0 and Mac checklist

## Milestone 2: students, on a practice class

1. Classes, students, practice class, remove practice data, delete student data
2. Create a class by pasting names
3. Seating chart
4. Notes and tags; student page and timeline
5. Capture parser
6. Quick capture window, global shortcut, undo
7. Note search, "who haven't I noticed?", students in the search box
8. Rubrics with starter templates
9. Assignments and scoring by student
10. Scoring by criterion, hide names, Final
11. Comment bank with starter set
12. What came up
13. Work sample attachments
14. Feedback slips and scores export
15. Conference sheet: drafting with evidence, chart, approval, batch print
16. Class view: timer, name picker, group maker, names-only seating
17. Export everything, extended to students
18. Release 0.3.0 and Mac checklist

## Milestone 3: Claude hand-off

1. Request and result formats, schemas, validator
2. Outbox and Send, with the no-student-data test
3. Results watcher, import, drafts inbox
4. The skill and its checker, zipped with each release
5. Lab draft
6. Rubric from directions
7. Lesson outline
8. Slides from outline
9. Hooks and check-ins
10. Release 0.4.0 and Mac checklist

## How the work is checked

- Every task starts with a failing test and ends with it passing.
- The real app is launched and driven on Linux on every push.
- The same tests run on GitHub's Mac machines for pushes to the main branch and for releases, along with a smoke test of the packaged app.
- Each milestone ships with a checklist for the things only the teacher's Mac can show: installing, the shortcut, dictation, printing, Quick Look, reminders, and lock on sleep.

## Timing

The aim is the Milestone 0 shell on her Mac as soon as the repository exists, Milestones 0 and 1 complete by Monday 2027-01-04, and Milestones 2 and 3 during her first week. The install step is the main risk to Monday, since it is the one part that cannot be rehearsed from here.
