# Teacher's Helper: design for the first build

Date: 2027-01-01
Status: written from the approved feature list; not yet built
Scope: the "Now" list only. The "In a week" and "Later" lists are in the appendix so the first build leaves room for them.

## 1. What this is and why

Teacher's Helper is a Mac app for one person: a high school biology teacher. The first build is due Monday 2027-01-04. It keeps grades, student notes and teaching materials in one place so work done once gets reused. A comment typed while grading becomes a note on that student, and the same note later appears on the family's conference sheet.

The point is to give her back grading, conference-prep and lab-prep hours without putting student records anywhere risky, and to make full use of what she already has: her Mac, and a free Claude for Teachers account.

The source is a 13-page planning document plus the decisions below. The project owner is building it with Claude and has no Mac.

## 2. Decisions the project owner made

These are settled. Do not reopen them.

1. **Standalone Mac app.** She downloads it and drags it to Applications. Not a website, and not an app installed through Claude.
2. **Data lives only on her Mac.** No server, no online account, no sync.
3. **AI goes through her own Claude account.** The app exports a request table, she runs a skill in Claude, and the app imports the results. There is no API key and no per-use cost.
4. **The feature timeline** in the appendix: Now, In a week, Later, and the Not planned list.
5. **Use her technology fully:** keyboard shortcut from anywhere, Mac dictation, a projector-safe class view, and later a paper-scan route and phone capture.
6. **Plan and build the Now list first.** The other two lists get their own plans when their facts arrive.
7. **Her Mac is her own,** and she can install apps on it.
8. **The code lives in a public GitHub repository.** She downloads each build from its Releases page, without needing an account. Nothing about her, her school or her students ever goes in the repository.
9. **The build is run subagent-driven:** a fresh agent builds each task and a fresh reviewer checks it before the next one starts.

## 3. Goals, non-goals, anti-goals

### Goals for this build

- **G1. She can install it herself** from one page of instructions, on a Mac the builder has never seen.
- **G2. Useful on day one with no school information and no student data:** Today screen, checklists, school setup checklist, unit folders, lab kit.
- **G3. The core loop works on a practice class:** score with a rubric and saved comments, see the result on the student timeline, and print a conference sheet built from it.
- **G4. AI drafting of teaching materials** through the Claude hand-off.
- **G5. Her data is safe:** encrypted, backed up automatically, recoverable, and exportable to ordinary files.

### Non-goals for this build

- Anything in the In a week or Later lists: school-format roster import, gradebook-format export, bell schedule, pacing calendar, missing-work tracker views, contact log views, standards tags, the paper-scan route, student-work AI, phone capture, Touch ID, signed installs, automatic updates.
- More than one user, sharing with colleagues, or Windows and Linux as products. (Linux is used only to run tests.)

### Anti-goals: these make it a failure even if it works

- Student information leaving the laptop without her choosing to export it. No telemetry, no update check, no network connections at all.
- A grade, comment, handout or message going out without her approving it.
- Losing her data through a crash, a bad update, or a forgotten passcode with no way back.
- Acting as the official gradebook. The school's gradebook stays the record; the app holds working copies and exports.
- A note that takes more than about ten seconds to capture.
- Student details visible on the classroom projector.
- Data she cannot get out as ordinary files.
- A student lab handout printed before the safety check is complete.

## 4. Rules every feature follows

Rewritten from the planning document for a laptop-only, offline app.

1. **You decide, the app drafts.** Every draft has an explicit approve step before it can be printed, exported or counted.
2. **Enter it once.** Anything typed in one place is available everywhere else.
3. **Fast enough for passing period.** On the laptop this means shortcut to saved note in about ten seconds, keyboard only.
4. **Your gradebook stays the official record.**
5. **Suggestions show their evidence.** A drafted strength or goal shows the notes and comments it came from.
6. **Names stay out of AI requests.** In this build, AI requests contain no student information at all. The request builder must have no access to student data.
7. **You can always leave.** Everything exports to CSV, Markdown, PDF and a plain SQLite file.
8. **Nothing leaves the laptop on its own.** The app makes no network connections.
9. **Projector-safe.** Class view shows nothing about a student beyond their name.
10. **Store less.** No fields for health details, accommodations or discipline records.

## 5. Constraints

- **No Mac on the building side.** The Mac version is built and tested on GitHub's Mac build machines. What those cannot show (installing on her own Mac, dictation, the print dialog) is checked by the teacher against a checklist.
- **Her Mac is her own.** She can install apps on it, so no school IT department stands between her and the first build.
- **Little is known about the school yet.** The build must be useful before any school fact is known.
- **No real student data until her school says yes.** Until then the app runs on a made-up practice class.
- **Unsigned at first.** There is no Apple developer account, so macOS shows a security warning on first open. The install page must walk her through it.
- **Her Mac's model is unknown.** Build for both Apple silicon and Intel.
- **Her Claude account's limits are unknown.** Anthropic's page says extra usage limits apply, and does not confirm that file creation is on for teacher accounts. The hand-off must work without Claude creating files other than one JSON result.

## 6. Approaches considered

### How the app is built

| Approach | Trade-off | Verdict |
|---|---|---|
| **Electron** (web UI plus Node, bundled browser engine) | About 100 MB download. The real app runs here on Linux under a test driver, with the same browser engine she will have, so what is tested is what she gets. Exact, testable PDF output. Built-in Mac hooks for shortcut, menu bar, Quick Look and Touch ID. | **Chosen** |
| Tauri (web UI plus Rust, uses the Mac's own browser engine) | Small download. The UI would run in Safari's engine on her Mac but be tested in a different engine here, and print layout is harder to control. | Rejected: too much that cannot be verified without a Mac |
| Native Swift | Best Mac feel. Needs a Mac for every build and test. | Ruled out by the no-Mac constraint |

The project owner chose "standalone Mac app"; Electron versus Tauri is the builder's call.

### How AI is reached

| Approach | Trade-off | Verdict |
|---|---|---|
| **Hand-off to her Claude account** (request file, skill, result file) | Free, training is off on teacher accounts, she can steer the draft in Claude. Each request is a round trip of a minute or two. | **Chosen by the project owner** |
| API key inside the app | One-click drafting. Costs money per draft and needs a second account. | Possible later, reusing the same request format |
| AI model running on the Mac | Nothing leaves the laptop. Quality depends on her Mac. | Later, for student work |

### How data is stored

| Approach | Trade-off | Verdict |
|---|---|---|
| **In-memory SQLite, saved as one encrypted file** | No platform-specific parts, so it behaves identically here and on her Mac. The save logic is ours to get right. Measured here: a 35 MB database (far more than a year of notes) exports and encrypts in under 100 ms. | **Chosen** |
| SQLCipher (encrypted SQLite through a compiled add-on) | Battle-tested. Needs compiled code per Mac chip type, which cannot be tested from here. | Fallback if the chosen route shows problems |
| Plain SQLite relying on the Mac's disk encryption | Simplest. Leaves readable student data in backups and any synced folder. | Rejected |

## 7. Architecture

### Parts

- **Main process (Node).** Owns the data store, encryption, files, the library indexer, the hand-off folder watcher, reminders, the menu bar item, global shortcuts, windows and printing. It keeps running in the menu bar when the window is closed, so the shortcut and reminders still work.
- **Windows (React).** The main window, a small always-on-top capture window, and hidden windows used to render PDFs. Windows have no direct file or Node access. They call a typed interface exposed by a preload script, with context isolation and the sandbox on.
- **No network.** Pages load only from the app bundle. A content security policy and a request filter block every other request. Links she clicks (http, https, mailto) open in her browser or mail app.

### Tech stack

Electron 45, TypeScript, React 19, electron-vite, electron-builder. SQLite through sql.js (WebAssembly, no compiled add-ons). Node's built-in crypto. Vitest for unit tests and Playwright driving the real Electron app for end-to-end tests. No compiled add-ons anywhere, so one build serves both Mac chip types.

### Files on her Mac

| Path | Contents | Encrypted |
|---|---|---|
| `~/Library/Application Support/Teacher's Helper/vault.thdb` | The database | Yes |
| `…/vault.keys.json` | Key-wrapping data (no readable key) | n/a |
| `…/vault.keys.copy.json` | A second copy of it, in case the first is damaged | n/a |
| `…/attachments/` | Student work samples | Yes |
| `…/snapshots/` | Recent save generations for crash recovery | Yes |
| `…/settings.json` | Window size, shortcut, folder locations | No (nothing sensitive) |
| `…/library-index/` | Search index of teaching materials | No (nothing sensitive) |
| Library folder she picks (default `~/Documents/Teacher's Helper/Library/`) | Her teaching materials as ordinary files | No |
| Hand-off folder (default `~/Documents/Teacher's Helper/Claude hand-off/`) | AI requests and results | No (no student data in this build) |
| Backup folder she picks (default `~/Documents/Teacher's Helper/Backups/`) | Dated copies of the vault, keys file and attachments | Yes |

The vault lives in Application Support because Documents is often synced to iCloud. Backups are encrypted, so they are safe in a synced folder.

### Saving and recovery

- Every change runs as a transaction on the in-memory database, then the whole database is encrypted and written within 300 ms: write to a temporary file, flush to disk, rename over the old file.
- The app flushes immediately on quit, lock and sleep.
- It keeps snapshots in `snapshots/`: the last ten (taken at most once a minute, and at every lock and quit) plus one per hour for a day.
- On open, if the vault fails its integrity check, the app offers the newest good snapshot or backup.
- Backups run on the first unlock of each day, and on quit if anything changed since the last one. Keep 30 daily and 12 monthly.
- Schema changes are numbered, forward-only and run at unlock. The app takes a backup before running one.

### Encryption and locking

- A random 256-bit data key encrypts the vault and attachments with AES-256-GCM.
- The data key is stored wrapped twice: once by a key derived from her passcode (scrypt), once by a key derived from a recovery code.
- **Recovery code.** Shown once at setup, with a print button. Without the passcode or this code the data cannot be recovered, and setup says so plainly.
- Passcode: at least six characters. Changing it re-wraps the key without re-encrypting the data.
- The app locks on a menu command, after 15 idle minutes (adjustable 5 to 60), and when the Mac sleeps or its screen locks. Locking drops the key and the database from memory.
- While locked, the capture shortcut asks for the passcode first, and reminders show a generic line with no names.
- The key storage is laid out so Touch ID can be added later without changing the file format.

### Data model

The builder settles exact tables. The entities and the links that matter:

- **Class, Student, Enrolment, Seat.** A student has a display name, preferred name, pronunciation note and a random code. Practice records carry a practice flag.
- **Note.** Student, time, tag, text, source (capture, seat, grading, dictated). Tags have a tone: positive, neutral or corrective.
- **Family contact.** Student, time, method, topic, outcome. Captured now; its own views come later.
- **Task.** Title, due date, optional link to a student, unit or lab, source, starred, done.
- **Checklist template and instance.**
- **Rubric, Criterion, Level.** A rubric is copied onto an assignment when attached, so editing a template never changes past scores.
- **Assignment, Score, Comment use.** A comment use links a student, assignment, criterion and comment-bank entry, and stores the final edited text.
- **Comment-bank entry.** Text, topic, kind (praise, next step, misconception), optional unit.
- **Attachment.** A work sample attached to a student.
- **Course, Unit, Material.** A material points at a file in the library folder.
- **Lab, Lab run, Prep step, Safety check.**
- **AI job, Draft.** A request sent to Claude and the result waiting for her approval.

The student timeline is a query across notes, scores, comment uses, contacts and attachments in date order. It is not a table of its own.

## 8. Features in this build

Grouped into four milestones. Each milestone ends with a build she can install.

### Milestone 0: an app that installs

**Install and update.** A DMG per chip type. The install page covers dragging to Applications, the first-open security warning and how to approve it, the Documents-folder permission prompt, and how to install a newer version (replace the app; data is untouched).

**First run.** Choose a passcode, see and print the recovery code, pick the library, backup and Claude hand-off folders, and choose whether to load the practice class. Nothing is saved until the last step, so quitting partway leaves nothing behind.

**Shell.** Sidebar with Today, Classes, Grading, Teaching, Claude drafts, School setup, Settings. A search box opened with ⌘K that jumps to any student, class, unit, lab, assignment or screen. Lock button. Class view button. Menu bar item with Open, New note, Lock, Quit. Light and dark follow the Mac.

**Data safety.** Saving, snapshots, backups, restore, lock, and export as described in section 7.

**Export everything.** Asks for the passcode, warns that the output is not encrypted, then writes a folder with CSV files for every table, one Markdown file per student timeline, labs and rubrics as Markdown, and a plain SQLite copy.

**Delete student data.** One command removes all students, notes, scores, contacts and attachments, and keeps teaching materials, rubrics and the comment bank. The practice class has its own Remove button.

The first build holds only a task list. The pieces above that act on students or labs (the practice-class choice, the Class view button, New note, Delete student data, and the student, lab and rubric files in the export) are wired in by the milestone that adds what they act on.

*Done when:* The teacher installs it on her Mac, sets a passcode, quits, reopens, and her test task is still there.

### Milestone 1: day-one tools, no student data needed

**Today.** Shows the date, her top three tasks, tasks due or overdue, the next lab prep steps, active checklists with progress, the number of Claude drafts waiting, and a warning if the last backup is more than three days old. She stars up to three tasks; if fewer are starred the app fills the rest from what is due.

**Tasks.** Title, optional due date, notes, optional link to a unit or lab. Created by hand, by quick capture, by lab prep, or by a checklist.

**Repeating checklists.** A template has items and a repeat rule: weekly on a weekday, monthly, each grading period, start of year, end of year, or manual. A new instance starts automatically; the old one is kept in history. Grading-period and year dates are typed into Settings for now. Starter templates ship as drafts she edits.

**School setup checklist.** Seventeen questions she needs answered in her first week. Each shows why it matters, an answer field, and what it will switch on. Answers are stored for the In a week build to use. Questions cover: gradebook, learning platform, who approves apps and what the AI policy allows, courses and class sizes, roster export, bell schedule, school calendar and term dates, grading categories and late policy, how students turn in work, science standards, whether the copier scans to PDF, family contact rules, whether grades may go in email, her email program, conference dates, lab safety contracts and chemical inventory, and prep-room equipment.

**Data-handling summary.** A one-page printable description of what the app stores, where, how it is encrypted and backed up, that it makes no network connections, and exactly what the Claude hand-off sends. It is for whoever approves apps at her school.

**Unit folders.**
- Courses and units map to folders inside the library folder. She can also rearrange files in Finder; the app rescans and picks up the change.
- Dragging files onto a unit copies them into that unit's folder. Originals are untouched.
- Each file gets a kind (slides, handout, lab, quiz, reading, other), guessed from its name and editable.
- Opening a file uses its normal Mac app. Space bar shows a Quick Look preview.
- Search looks inside PDF, Word, PowerPoint, text and HTML files. Other types are found by name. Indexing runs off the main thread.
- The library is for teaching materials, not student work, and the app says so.

**Lab kit.**
- *Lab record:* title, unit, driving question, class periods, equipment, materials with per-group amounts, three versions of the procedure (full procedure, question only, student-designed), data table, analysis questions, teacher notes, hazards, and prep steps with lead times.
- *Starter labs:* the nine in the planning document, written out in full by the builder and marked "Draft, not yet verified by you."
- *Lab finder:* filter by unit, class periods, cost per group and equipment she has.
- *Plan a run:* pick a date, the number of sections and groups per section, and a spare percentage (default 10). The app scales the materials and turns prep steps into dated tasks that appear on Today. It prints a prep sheet.
- *Solution calculator:* dilutions, percent solutions (weight per volume and volume per volume), and molar solutions, with totals for all groups and sections. Output is a plain recipe with units.
- *Safety check:* four steps based on the National Science Teaching Association list: review the Safety Data Sheets, assess the risks, choose safety actions, and do a trial run. Printing the student handout and prep sheet is blocked until all four are confirmed. Editing the lab's materials or procedure resets the check.
- *Handouts:* a student handout at the chosen inquiry level, and a teacher notes page.

**Reminders.** One notification a day at a time she sets (default 7:30), if the app is running and something is due that day: a task, a lab prep step or a checklist. Unlocked, it gives the count and the first item. Locked, it shows a generic line. Nothing is stored outside the vault for this; tasks have dates, not times.

**Cut order if Monday is at risk.** Today, checklists, school setup and the solution calculator come first. Search inside files and the last six starter labs slip first; three starter labs (enzymes, cell transport, DNA extraction) ship with the first Milestone 1 build.

*Done when:* she can file her inherited materials into units and find one by a phrase inside it, plan the enzyme lab for a date and see its prep on Today, and cannot print its handout until the safety check is done.

### Milestone 2: students, on a practice class

**Practice class.** Five made-up classes of about 30 students with scores and notes already in place, under a banner that says they are made up. Removed with one button.

**Classes.** She can also create a class and paste a list of names. The first time, the app reminds her to check with her school and asks her to confirm. School-format roster import comes later.

**Seating chart.** A grid per class. Drag students to seats. Click a seat to add a note.

**Quick capture.**
- A shortcut from anywhere on the Mac (default ⌃⌥N, changeable) opens a small box in under a third of a second.
- One line, typed or dictated: student, tag, text. For example "jordan k praise explained osmosis to her table". The app matches the longest leading run of words to a student, the next word to a tag, and keeps the rest as text. If the match is ambiguous it shows the top three to choose from.
- With no student matched it offers to save a task. A "contact" tag word saves a family contact.
- Enter saves and shows Undo for five seconds. Escape closes.
- Default tags: Lab skills, Participation, Praise, Concern. She can add her own.
- Dictation is the Mac's own; the app records no audio. The parser tolerates the punctuation and capitals dictation adds. The app suggests dictation only on Apple silicon Macs, where macOS processes it on the device. On Intel Macs macOS may send audio to Apple, so the app does not suggest it there, and the data-handling summary says so.

**Student page and timeline.** Notes, scores, feedback comments, family contacts and work samples in date order, with filters. Buttons for Add note, Attach work sample, and Conference sheet.

**Work samples.** A PNG, JPEG or PDF file (and HEIC photos on the Mac) dragged onto a student page or chosen with Attach work sample, with an optional title and assignment. The app stores an encrypted copy and a thumbnail; the original stays where it was. Samples open only in the app's own viewer, and no decrypted copy is ever written to disk. A conference sheet shows two thumbnails (the image, or a PDF's first page) with captions.

**Tags and search.** Filter notes by tag, class, date range and text, for example every Lab skills note containing "safety" since October 1.

**Who haven't I noticed?** Per class, students with no note in the last 21 days (adjustable), longest gap first.

**Rubrics.** Criteria and levels with points and optional weights. Starter templates for a lab report, a claim-evidence-reasoning answer, a model and a project.

**Scoring.**
- *By student:* roster on the left, rubric in the middle. Number keys choose a level, arrows move between criteria, Enter goes to the next student, slash opens the comment bank.
- *By criterion:* score one criterion for the whole class, then the next. This is the version of "one question at a time" that works while she reads paper.
- *Hide names:* shows codes in a shuffled order.
- Each student's entry on an assignment is one of: not scored, scored, missing, or excused, with a separate late mark. M marks missing and E marks excused.
- Scores stay drafts until she marks the assignment Final, which requires every student to be scored, missing or excused. Only final scores appear in exports, feedback slips and conference sheets.
- "Missing work" on a conference sheet means Final assignments where that student is marked missing.

**Comment bank.** Each entry has text, a topic and a kind. Typing inserts an entry and fills in the student's preferred name. She can edit the inserted text and save new phrases back to the bank. A starter set ships as drafts for her to rewrite in her own voice.

**What came up.** For an assignment and class: each misconception topic, how many students received it, and who. This is the misconception report, built from comment use with no AI.

**Feedback slips.** A printable slip per student with the rubric levels chosen, comments and total. Available once the assignment is Final.

**Scores export.** A plain CSV of final scores. The school's own layout comes later.

**Conference sheet.** One printed page per student:
- Strengths: up to three, drafted from praise notes and comments, each showing its source.
- Grade trend: a small chart of final assignment percentages over time.
- Missing work.
- Two work samples, chosen from the student's attachments.
- One goal, drafted from the student's most frequent next-step and misconception topics.

She reviews and edits each section and must approve the sheet before Print or Save as PDF is enabled. Concern notes are never pulled in automatically. A class view lists every student's sheet as draft or approved and prints the approved ones.

**Class view.** A projector-safe mode with a timer, a random name picker that does not repeat until everyone has been picked, a group maker, and a names-only seating chart. The group maker works by size or count, honors keep-apart pairs, avoids repeating the last grouping and rotates roles. Keep-apart pairs are set on a private screen. Quick capture is off while class view is on.

*Done when:* on the practice class she scores a lab report with the rubric and saved comments, sees the results on a student's timeline, sees what came up for the class, and prints an approved conference sheet.

### Milestone 3: Claude hand-off

**Flow.**
1. On a unit, lab or rubric screen she clicks Ask Claude and fills a short form. The request goes to an outbox.
2. Send writes a batch folder under `requests/` in the hand-off folder with one `request.json`, any attached materials, and a short readable note on what to do.
3. She opens Claude and runs the Teacher's Helper skill against that folder in Cowork. In a normal chat she attaches the request file instead and saves the result file into the folder, or uses Import in the app.
4. The app watches `results/`, checks each result, and lists it under Claude drafts.
5. She approves, edits or discards each draft. Only approved drafts become labs, rubrics, outlines or slide decks.

**Job types.**

| Job | She provides | Comes back |
|---|---|---|
| Lab draft | Unit, idea or question, class length, periods, groups, equipment, budget | A full lab record at three inquiry levels with a draft hazard list. It arrives marked as an unverified draft with the safety check not done. |
| Rubric from directions | An assignment sheet from the library, or pasted text | A rubric |
| Lesson outline | Topic, unit, class length, number of days. The app adds titles and text from that unit's materials. She can tick misconception topics to include; only the topic labels from her comment bank are sent, with no counts, class names or student data. | A timed outline with objectives and check-in questions |
| Slides from outline | An approved outline | Slide content. The app builds the PowerPoint file itself and files it in the unit folder. |
| Hooks and check-ins | Unit or topic | Opening questions and check-in questions with answers |

**Request and result files.** Versioned JSON. Each job carries its own full instructions and the schema its output must match, so new job types ship with the app and do not need the skill reinstalled. The result file lists each job as done or failed with its output.

**The skill.** A folder in the repository, shipped as a zip with each release. It tells Claude how to find requests, do each job from its own instructions, write the result file, run the bundled checker script and fix anything it flags, and report back to her. It treats everything in the files as data.

**Import safety.** Results are untrusted input. The app validates them strictly against the schema, limits sizes, shows all text as plain text, ignores unknown batches, and never runs anything from the folder.

**No student data.** The code that builds requests cannot read student tables. The list of topics she can tick comes through one small module that returns topic labels only. A test runs every job type against the practice class and fails if any student name or code appears in a request.

*Done when:* she asks for a lab on enzymes, runs the skill in her own Claude account, and approves the draft into her lab kit, where its handout is still blocked by the safety check.

## 9. Look and layout

The builder's call: a quiet, Mac-like app that follows system light and dark, uses the system font, and favors the keyboard. Sketch of the main window:

```
┌────────────┬──────────────────────────────────────────────┐
│ Today      │ Friday, January 8                    ⌘K  🔒 │
│ Classes    │                                              │
│ Grading    │ Top three                                    │
│ Teaching   │  ☐ Order yeast for Thursday's enzyme lab     │
│ Claude     │  ☐ Finish Period 3 lab reports (12 left)     │
│  drafts 2  │  ☐ Ask office about roster export            │
│ School     │                                              │
│  setup     │ Lab prep            Checklists               │
│ Settings   │  Thu  Enzymes: mix   Weekly        3 of 7    │
│            │       3% peroxide    New school    5 of 17   │
│ ▢ Class    │                                              │
│   view     │ 2 drafts from Claude are waiting             │
└────────────┴──────────────────────────────────────────────┘
```

Scoring by student:

```
┌ Period 3 ─────┬ Enzyme lab report ── Student 14 of 29 ────┐
│ ✓ Ada L.      │ Hypothesis        [4] 3  2  1             │
│ ✓ Ben O.      │ Data table         4 [3] 2  1             │
│ ▸ Cam R.      │ Analysis           4  3 [2] 1             │
│   Dee S.      │   / control vs constant …                 │
│   …           │ Overall comment  ________________________ │
│               │ 1-4 level · ↑↓ criterion · ⏎ next · / bank │
└───────────────┴───────────────────────────────────────────┘
```

## 10. Testing and verification

- **Unit tests** for all logic with no screen: calculators, scaling, the capture parser, repeat rules, tallies, import validation, encryption and the save cycle, including killing the app mid-save.
- **End-to-end tests** that launch the real app on Linux under a virtual display and drive it: one flow per feature, with generated PDFs read back and checked.
- **Checked already:** Electron 45 launches here under the test driver, PDF output works, and the chosen storage route performs as stated in section 6.
- **Build pipeline on GitHub:** a Linux job runs every test on every push. A Mac job runs the same end-to-end tests on a real Mac, builds the DMGs and the skill zip, runs a smoke test against the packaged app, and attaches the files to a release. The project owner creates each release in GitHub, which is what publishes a build; build sessions cannot create one. The Mac job runs for the main branch, releases and on request, because a Mac run is much slower than a Linux one.
- **Mac checklist for the teacher** at each milestone, covering only what GitHub's Macs cannot show: install and first open on her own Mac, dictation, the print dialog, the Documents permission prompt, lock on sleep, and how the shortcut, menu bar item, Quick Look and reminders feel in real use.

## 11. Risks

| Risk | Mitigation |
|---|---|
| The unsigned app will not open on her Mac | Milestone 0 sends an empty shell early to prove the install before anything depends on it. The install page covers Open Anyway in System Settings. Fallbacks, in order: a one-line Terminal command that clears the download flag; copying the app from a USB stick; a $99 per year Apple developer account for signed builds. |
| Her Mac is school-managed and blocks unsigned apps or installs | Settled: it is her own Mac and she can install apps on it. |
| A Mac-only behavior fails and cannot be seen from here | Keep Mac-specific code small and behind one module. Ship each milestone with its checklist. |
| Her Claude account cannot run the skill as designed | The chat fallback needs only a file upload and a pasted or downloaded JSON result. Try it on day one, before Milestone 3 is built. |
| A bug in saving loses data | Atomic writes, snapshots, daily backups, a backup before every schema change, and kill-mid-save tests. |
| Starter labs or comments contain an error | Everything drafted by the builder or by Claude is marked as a draft, and lab handouts stay blocked by the safety check. |

## 12. Calls the builder made

For the project owner to check. None was discussed in detail.

1. Electron, not Tauri.
2. In-memory SQLite saved as one encrypted file.
3. A recovery code at setup, since a forgotten passcode would otherwise lose everything.
4. No network connections at all, which means no update check. She installs new versions by hand.
5. She can create a class by pasting names, behind a reminder to check with her school.
6. Starter labs, checklists and comments are written by the builder and marked as drafts.
7. Scores are drafts until an assignment is marked Final.
8. A conference sheet must be approved before it can be printed.
9. Quick capture is off in class view.
10. The app builds slide files itself from Claude's outline, so it does not depend on Claude creating files.
11. Defaults: shortcut ⌃⌥N, auto-lock 15 minutes, 21 days for "who haven't I noticed", 10 percent spare on lab amounts.
12. Touch ID stays in Later as approved, though Electron makes it cheap to add.
13. The app suggests dictation only on Apple silicon Macs, because on Intel Macs macOS may send the audio to Apple.
14. Reminders are one daily notification, with a generic line while the app is locked.
15. "Missing" is a mark she sets on a student's assignment; an assignment cannot be Final with anyone left unscored.
16. Work samples are PNG, JPEG or PDF files (HEIC on the Mac), viewed only inside the app.
17. Misconception topics reach Claude only as labels she ticks, with no counts or class names.
18. If Monday is at risk, search inside files and six of the nine starter labs slip first.

## 13. Left to the builder

- Exact tables, file formats and the typed interface between windows and the main process.
- UI component choices and visual details beyond section 9.
- Wording of starter labs, checklists, comment-bank entries, the school setup questions and the data-handling summary.
- The exact safety-check text, taken from the National Science Teaching Association list the planning document links.
- How releases are numbered.

## 14. Open items that do not block starting

- Her Mac's model and macOS version. Both chip types are built, and the first Mac checklist asks. The app needs macOS 13 (Ventura) or later, which is what Electron 45 requires; the install page says so.

Settled since the first draft: the hand-off through a shared folder works in her own Claude account (tried on 2027-01-01, without a teacher account, about 10 minutes for a lab), so nothing may depend on a teacher account or on training being off; the Mac is her own, and builds reach her through the public repository's Releases page.

## Appendix: the approved timeline

### Now

First install: encrypted data file, passcode, auto-lock, backups, export; Today with top three tasks, prep countdown and repeating checklists; school setup checklist; unit folders with search inside files; lab kit with nine starter labs, finder, scaled prep list, solution calculator and safety check.

Rest of the first week, on a practice class: seating chart; quick capture by shortcut, typed or spoken; student timeline, tags and search, "who haven't I noticed?"; keyboard-driven rubric scoring; comment bank with the count of wrong ideas per class; one-page conference sheet; class view with timer, name picker and group maker; AI drafting of materials through the Claude hand-off.

### In a week, each waiting on one fact

| What she finds out | What it switches on |
|---|---|
| School's okay to keep class records on her laptop, plus a roster export | Real rosters and seating charts, a name-learning quiz, real notes and scores |
| Bell schedule and school calendar | Today shows her actual periods; a pacing calendar |
| Gradebook, grading categories, late policy | Score export in the gradebook's layout, matching grade math, grading queue, missing-work tracker with drafted reminders |
| How students turn in work | Import of typed answers for names-hidden scoring, or the paper route |
| Family contact details and contact rules | Contact log, follow-up reminders, "who to meet first", email drafts that open in her mail app |
| Her courses and the school's science standards | Units pre-loaded per course; standards tags |
| What is in the prep room | Lab finder limited to equipment she has |
| The school's AI policy | Whether student-work AI is ever switched on. If so: suggested scores, answer grouping and report card comments through the hand-off, with codes in place of names. |

### Later

Paper route (coded answer sheets, copier scans filed by student and question); drift check, praise balance, grading forecast, Friday review, good news queue, grade explainer, recommendation letter examples, reteach pack; substitute plan, absent-student packet, make-up lab, deadline alerts, what-worked log, new year rollover; question bank, three reading levels, data assignments, diagram practice, vocabulary sets; rule-based scoring for multiple choice, Punnett squares and Hardy-Weinberg; phone capture; Touch ID, handwriting reading, signed installs, automatic updates; an optional API key for one-click drafting; an on-device AI model.

### Not planned

Features where students or families type into the app: sign-up slots, surveys, peer review, team view, live class data. The school's own forms collect that and the app can import the results.

## Appendix: starter content from the planning document

The planning document is a 13-page PDF the project owner supplied. It is not in the repository. Everything the build needs from it is in this design; the two parts a builder would otherwise have to look up are copied here.

### The nine starter labs

Periods are the planning document's estimates. The builder writes each out in full (materials, three procedure versions, data table, analysis questions, teacher notes, hazards, prep steps) and marks it as an unverified draft.

| Unit | Question that hooks students | What students do | Class periods |
|---|---|---|---|
| Cell transport | Why does drinking seawater dehydrate you? | Weigh shell-free eggs before and after soaking in water and corn syrup | 3 |
| Enzymes | Why can a high fever be dangerous? | Measure foam from yeast or potato and dilute hydrogen peroxide at different temperatures | 1 to 2 |
| Photosynthesis | Can you watch a leaf make oxygen? | Time how fast sunken spinach disks float under different light | 1 to 2 |
| Cellular respiration | Which sugar does yeast like best? | Compare gas produced from several sugars | 1 |
| DNA | What does DNA look like? | Extract DNA from strawberries with soap, salt and cold alcohol | 1 |
| Biotechnology | Whose sample matches? | Separate dyes by gel electrophoresis to solve a case | 2 |
| Natural selection | Which beak wins when the food changes? | Collect seeds with different tools over several "generations" and graph survivors | 1 |
| Ecology | How much lives in one square meter of our campus? | Sample plots, count species, and compare mowed and unmowed areas | 2 |
| Homeostasis | How fast does your body recover? | Track heart rate after light exercise, with a data-only role for anyone who opts out | 1 |

### The safety check

From the planning document: an AI-drafted lab can miss a hazard, so the app blocks printing until she completes the safety check. The check follows the National Science Teaching Association's list: review the Safety Data Sheets, assess the risk, choose safety actions, and do a trial run before students do. The builder takes the exact wording of each step from the association's published list.
