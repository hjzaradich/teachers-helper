# Day-One Tools (Milestone 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything the teacher can use on her first day with no student data: Today, checklists, school setup, unit folders with search inside files, and a lab kit that will not print a handout until its safety check is done.

**Architecture:** A short shared foundation (F1 to F3) lays down every table, every typed channel name and the printing service. Three tracks then build at the same time, each only in its own folders: Today (A), Library (B) and Labs (C). One session joins them and finishes the milestone (J1, J2). Logic is pure functions in `src/shared/` or `src/main/features/`, so most of it is tested without a window.

**Tech Stack:** As Milestone 0, plus two runtime dependencies: `unpdf` 3.1.1 (text from PDFs) and `fflate` 0.8.4 (opens Word and PowerPoint files). Both are plain JavaScript.

**Spec:** `docs/superpowers/specs/2027-01-01-teachers-helper-design.md` (sections 3, 4, 5, 7, 8 "Milestone 1", 9, 10 and both appendices). Overview: `docs/superpowers/plans/2027-01-01-build-plan.md`.

## Global Constraints

- Everything under Global Constraints in `2027-01-01-m0-installable-shell.md` still holds, except the branch rule, which is replaced under "Branches" below.
- No compiled add-ons. Do not install `pdfjs-dist`: it pulls in a compiled canvas. `unpdf` names that canvas as an optional peer, which npm does not install. `find node_modules -name '*.node'` must list nothing that `dependencies` brings in.
- No network connections. Printed pages load from `app://bundle/print/`.
- No student data, and no field meant for any.
- Dates without a time are `YYYY-MM-DD` strings in the Mac's own time zone. Never make one with `toISOString()`. Get today from `ctx.clock` through `localDate`.
- Every print or PDF gate is enforced in the main process from the database. A disabled button is a courtesy, not the gate.
- Nothing in the library folder is ever overwritten or deleted by the app. Files dropped onto a unit are copied.
- Errors she sees are `PlainError` sentences. Logs never hold task titles, answers or file contents.
- Starter labs and starter checklists are marked `Draft, not yet verified by you.` exactly.
- Default spare percentage 10. Default reminder time 07:30. Backup warning after more than three days. At most three starred open tasks.
- Inputs from a window are checked with a strict zod schema in `handle`, as in Milestone 0.

## Review Focus

1. **The library folder is missing** (unplugged drive, renamed in Finder, permission refused): the app says so, keeps every course, unit and file kind, and writes nothing. (B2)
2. **A lab is edited in another way after its safety check was done**, or a handout is asked for by a direct call to the channel: it does not print. (C4)
3. **The app was closed for weeks, or the Mac slept through midnight**: one new checklist starts, not one for each week missed, and Today moves to the right day. (F2, A2)
4. **Names typed by other people**: accents stored in the Mac's split form, emoji, slashes, a 300-character title, a file named `Syllabus.pdf` (not a lab). Matching ignores how accents are stored, and the file is found. (B2, B3)
5. **A file that cannot be read** (password-protected PDF, damaged Word file, huge scan, an iCloud file that is not downloaded): it is still listed and found by name, and indexing goes on to the next file. (B4)

## How the work runs in parallel

### Order

```
M0 Task 14 lands ──> F1 ──> F2 ──> F3 ──┬──> Track A: A1 A2 A3 A4 A5 ──┐
                                        ├──> Track B: B1 B2 B3 B4 B5 ──┼──> J1 ──> J2
                                        └──> Track C: C1 C2 C3 C4 C5 ──┘
```

Tasks inside a track run in order. Tracks never wait for each other. F1 starts when Milestone 0's Tasks 13 and 14 are on `m0-installable-shell`, because both edit files that F1 and F2 edit. It does not wait for Milestone 0 to be merged into `main`.

### Branches

- The milestone branch is `m1-day-one-tools`, made from `m0-installable-shell`. The foundation, every join and the last tasks are committed there. It must always start, because the Windows test copy runs it.
- Each track works on a branch of its own, made from the milestone branch after F3. A track run in its own project thread uses the branch that thread is given. Its name must not start with `m1-`, or the Windows shortcut could open it.
- Until Milestone 0 is merged, take its fixes with `git merge origin/m0-installable-shell` into the milestone branch. After it is merged, merge `origin/main` instead. Milestone 0 is merged with a merge commit, as `docs/handoff.md` says; a squash would break this history.

### Who owns which files

A track edits only its own row. Anything else it needs goes to the joining session as a request, which makes the change on the milestone branch, and the track merges that branch.

| Owner | Files |
|---|---|
| Foundation, then the joining session | `package.json`, `package-lock.json`, `electron.vite.config.ts`, `tsconfig*.json`, `src/main/index.ts`, `src/main/test-hooks.ts`, `src/main/settings.ts`, `src/main/day.ts`, `src/main/features/context.ts`, `src/main/vault/migrations.ts`, `src/main/repos/tasks.ts`, `src/main/content/index.ts`, `src/main/content/index.test.ts`, `src/main/printing/printer.ts`, `src/main/printing/html.ts`, `src/main/security/**`, `src/shared/ipc-contract.ts`, `src/shared/types.ts`, `src/shared/content-formats.ts`, `src/shared/lab-record.ts`, `src/shared/dates.ts`, `src/renderer/src/App.tsx`, `routes.ts`, `screens/Settings.tsx`, `screens/Teaching.tsx`, `styles/base.css`, `styles/tokens.css`, `e2e/fixtures.ts`, `docs/handoff.md` |
| Track A | `src/shared/contract/today.ts`, `src/shared/today/**`, `src/main/features/today/**`, `src/renderer/src/features/today/**`, `src/renderer/src/screens/Today.tsx`, `e2e/today.spec.ts`, `e2e/checklists.spec.ts`, `e2e/school-setup.spec.ts`, `e2e/reminders.spec.ts` |
| Track B | `src/shared/contract/library.ts`, `src/shared/library/**`, `src/shared/calc/solutions*.ts`, `src/main/features/library/**`, `src/renderer/src/features/library/**`, `src/renderer/src/features/calculator/**`, `e2e/library*.spec.ts`, `e2e/calculator.spec.ts` |
| Track C | `src/shared/contract/labs.ts`, `src/shared/labs/**`, `src/main/features/labs/**`, `src/renderer/src/features/labs/**`, `src/main/vault/export-all*.ts`, `e2e/labs*.spec.ts` |
| "Write starter labs and templates" thread (branch `claude/project-thread-ueocwi`) | `src/main/content/**` except `index.ts` and `index.test.ts` |
| "Build Claude hand-off trial kit" thread (branch `claude/project-thread-sgx254`) | `src/main/handoff/`, `skill/`, `trial-kit/`, `scripts/build-trial-kit.js` |

### Database migrations

F1 adds version 2 with every table of this milestone. Tracks add no migration. If a track finds that a table is wrong, the joining session adds the next version number on the milestone branch. An existing version is never edited once pushed, because the Windows test copy may have run it. Two tracks choosing numbers for themselves could make the app skip one.

### Joining

After each finished task, or at the latest at the end of the track:

1. In the track: merge the milestone branch in, then run lint, type check, unit tests and the track's own end-to-end files. Push.
2. The joining session merges the track with `git merge --no-ff`, runs the whole suite once, and pushes. A conflict outside the track's own row means somebody broke the ownership table: find out why before resolving it.

Each track keeps its own ledger, `.superpowers/sdd/2027-01-01-m1-day-one-tools/progress-a.md` (`-b`, `-c`, and `progress.md` for the foundation and the joins), so ledgers never conflict.

### What the foundation settled for the tracks

- Register every channel with `{ requiresUnlocked: true }`; `handle` does not assume it.
- Build a document inside `vault.read`, and call `ctx.printer.output` after it: a save window can stay open, and a lock waits for reads. `title` names the PDF and is not printed, so put an `h1` in `body`. The building blocks for paper are described at the top of `src/main/printing/html.ts`, with an example in `sample.ts`.
- In tests, look for short phrases in `lastPdfText`: words that wrap have a line break, and it includes `Page 1 of 2`.
- Labels in the search box must be unique, because equal ones count as one. Name the course, `unit` or `lab` in them.
- Deleting a unit or a lab clears or removes tasks too, so announce `task` as changed along with your own tables.
- `Task.doneAt` is null for a task finished under version 1. Sort those last.
- Nothing announces a new library folder chosen in Settings. Compare `ctx.settings.get().libraryDir` at `library:get` and when the window gets focus.
- `pathsOf` gives an empty text for something that is not a file on the disk, such as a picture dragged from a browser.
- `setNow` in the test hooks stops the clock at that moment.
- `unpdf` stays outside the bundle and wants a `Uint8Array`, not a `Buffer`. This was proved in the packaged Linux app: `import workerPath from './index-worker?modulePath'`, then `utilityProcess.fork(workerPath, [], { serviceName: 'Library index', stdio: 'pipe' })` once the app is ready; the worker listens on `process.parentPort`. Ending it at quit is Track B's to do, through `app.on('will-quit')`.
- The router is a data router, so `useBlocker` works for "ask before leaving".
- Labs say `perGroup` for equipment, as a fraction where groups share it. Round up once per section.

### What comes from other threads

- **Starter content.** Files in the shapes of `src/shared/content-formats.ts`: `src/main/content/labs/<key>.json`, `checklists.json`, `school-questions.json`, `safety-check.json`. All of it, with nine labs, was merged in F1. Tracks use the files as they are and do not write content. Labs that arrive later need no code change.
- **Hand-off trial kit** (build plan item 13). Merged in F1. Whoever changes `labContentSchema` runs `npx vitest run src/main/handoff -u`.

## File Structure

```
src/shared/
  content-formats.ts      exists: shapes of labs, checklists, school questions
  lab-record.ts           the looser check for labs she edits
  dates.ts                localDate, addDays
  contract/today.ts, library.ts, labs.ts     each track's channels and types
  today/repeat.ts         when a checklist is due to start
  library/kinds.ts, match.ts                 file kinds, text matching
  calc/solutions.ts       solution calculator
  labs/scale.ts, find.ts  amounts for a run, lab finder
src/main/
  day.ts                  tells features about unlocks and new days
  content/index.ts        loads the starter content
  printing/html.ts        escaping template
  printing/printer.ts     PDF, print window, save as PDF
  features/context.ts     FeatureContext
  features/today/         index.ts, today.ts, checklists.ts, school.ts, reminders.ts, data-summary.ts
  features/library/       index.ts, scan.ts, sync.ts, add-files.ts, open.ts, extract.ts, index-worker.ts, index-client.ts
  features/labs/          index.ts, labs.ts, runs.ts, safety.ts, documents.ts, markdown.ts
src/renderer/src/features/
  today/, library/, calculator/, labs/       screens, one CSS file each, Palette.tsx where named
```

---

## Foundation

### Task F1: Tables, tasks with links, and starter content

**Files:**
- Create: `src/shared/dates.ts`, `src/shared/lab-record.ts`, `src/main/content/index.ts`
- Modify: `src/main/vault/migrations.ts`, `src/main/repos/tasks.ts`, `src/main/ipc/handlers/tasks.ts`, `src/shared/types.ts`, `src/shared/ipc-contract.ts`, `tsconfig.json` (`resolveJsonModule`; `vite/client` types for `import.meta.glob`), `src/main/vault/export-all.test.ts` and `e2e/export.spec.ts` (new tables and the `task.csv` header), the latest version number in `migrations.test.ts`
- Test: `src/shared/dates.test.ts`, `src/shared/lab-record.test.ts`, `src/main/content/index.test.ts` (`content.test.ts` belongs to the starter content), `src/main/repos/tasks.test.ts`, `src/main/vault/migrations.test.ts`

Before the first step: create `m1-day-one-tools` from `m0-installable-shell`, then merge the branch holding this plan and the starter content branch.

**Interfaces:**
- Consumes: `Db`, `Migration`, `labContentSchema`, `starterLabSchema`, `starterChecklistSchema`, `schoolQuestionSchema`.
- Produces:

```ts
// shared/dates.ts
function localDate(d: Date): string;                    // 'YYYY-MM-DD' in the local time zone
function addDays(date: string, days: number): string;
function isRealDate(text: string): boolean;             // moved from repos/tasks.ts

// shared/lab-record.ts: same type as LabContent, but every text except the title may be empty and every list may be empty
const labRecordSchema: z.ZodType<LabContent>;
function blankLab(title: string): LabContent;

// shared/types.ts
type TaskSource = 'own' | 'lab-prep' | 'checklist';
type TaskLink = { kind: 'unit' | 'lab'; id: string; title: string };
interface Task { id; title; dueDate; done; doneAt: string | null; createdAt; notes: string; starred: boolean; source: TaskSource; link: TaskLink | null }

// main/repos/tasks.ts
interface NewTask { title: string; dueDate?: string | null; notes?: string; link?: { kind: 'unit' | 'lab'; id: string } | null; source?: TaskSource; labRunId?: string; prepDaysBefore?: number }
function addTask(db: Db, input: NewTask, now: Date): Task;
function updateTask(db: Db, id: string, patch: { title?: string; dueDate?: string | null; notes?: string; link?: { kind: 'unit' | 'lab'; id: string } | null }): void;
function setTaskStarred(db: Db, id: string, starred: boolean): void;
function setTaskDone(db: Db, id: string, done: boolean, now: Date): void;   // doneAt is when it was first finished, and null again after an undo

// contract: 'tasks:add' takes title, dueDate, notes and link (never source); new 'tasks:update' and 'tasks:setStarred'

// main/content/index.ts
const starterLabs: StarterLab[]; const starterChecklists: StarterChecklist[]; const schoolQuestions: SchoolQuestion[];
const safetySteps: { key: SafetyStep; title: string; detail: string }[];   // SafetyStep = 'sds' | 'risks' | 'actions' | 'trial-run', exported from shared/types.ts
```

Migration 2, named `day-one tools`:

```sql
CREATE TABLE course(id TEXT PRIMARY KEY, name TEXT NOT NULL, folder TEXT NOT NULL UNIQUE, position INTEGER NOT NULL);
CREATE TABLE unit(id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES course(id) ON DELETE CASCADE, name TEXT NOT NULL,
  folder TEXT NOT NULL, position INTEGER NOT NULL, missing INTEGER NOT NULL DEFAULT 0, UNIQUE(course_id, folder));
CREATE TABLE material(id TEXT PRIMARY KEY, unit_id TEXT NOT NULL REFERENCES unit(id) ON DELETE CASCADE, path TEXT NOT NULL,
  kind TEXT NOT NULL, bytes INTEGER NOT NULL, modified_ms INTEGER NOT NULL, UNIQUE(unit_id, path));
CREATE TABLE lab(id TEXT PRIMARY KEY, starter_key TEXT UNIQUE, unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL, title TEXT NOT NULL,
  content TEXT NOT NULL, source TEXT NOT NULL, verified_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE lab_safety(lab_id TEXT NOT NULL REFERENCES lab(id) ON DELETE CASCADE, step TEXT NOT NULL, confirmed_at TEXT NOT NULL, PRIMARY KEY(lab_id, step));
CREATE TABLE lab_run(id TEXT PRIMARY KEY, lab_id TEXT NOT NULL REFERENCES lab(id) ON DELETE CASCADE, date TEXT NOT NULL, sections INTEGER NOT NULL,
  groups_per_section INTEGER NOT NULL, spare_percent REAL NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE owned_equipment(name TEXT PRIMARY KEY COLLATE NOCASE);
CREATE TABLE checklist_template(id TEXT PRIMARY KEY, starter_key TEXT UNIQUE, title TEXT NOT NULL, repeat TEXT NOT NULL,
  draft INTEGER NOT NULL, active_since TEXT, created_at TEXT NOT NULL);
CREATE TABLE checklist_template_item(id TEXT PRIMARY KEY, template_id TEXT NOT NULL REFERENCES checklist_template(id) ON DELETE CASCADE, text TEXT NOT NULL, position INTEGER NOT NULL);
CREATE TABLE checklist(id TEXT PRIMARY KEY, template_id TEXT REFERENCES checklist_template(id) ON DELETE SET NULL, title TEXT NOT NULL, started_on TEXT NOT NULL, closed_at TEXT);
CREATE TABLE checklist_item(id TEXT PRIMARY KEY, checklist_id TEXT NOT NULL REFERENCES checklist(id) ON DELETE CASCADE, text TEXT NOT NULL, position INTEGER NOT NULL, done_at TEXT);
CREATE TABLE school_date(id TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL, date TEXT NOT NULL);
CREATE TABLE school_answer(key TEXT PRIMARY KEY, answer TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE starter_seed(key TEXT PRIMARY KEY);
ALTER TABLE task ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE task ADD COLUMN starred INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task ADD COLUMN source TEXT NOT NULL DEFAULT 'own';
ALTER TABLE task ADD COLUMN unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL;
ALTER TABLE task ADD COLUMN lab_id TEXT REFERENCES lab(id) ON DELETE SET NULL;
ALTER TABLE task ADD COLUMN lab_run_id TEXT REFERENCES lab_run(id) ON DELETE CASCADE;
ALTER TABLE task ADD COLUMN prep_days_before INTEGER;
ALTER TABLE task ADD COLUMN done_at TEXT;
```

`starter_seed` remembers what has been added (`lab:<key>` and `checklist:<key>`), so a starter she deletes does not come back. Notes are limited to 5,000 characters.

- [ ] **Step 1: Write the failing tests**

```ts
it('keeps tasks from version 1 and gives them the new fields', () => {
  migrate(db, MIGRATIONS.slice(0, 1));
  db.run("INSERT INTO task(id,title,created_at) VALUES('1','Order yeast','2027-01-04T08:00:00Z')");
  migrate(db);
  expect(listTasks(db)).toEqual([expect.objectContaining({ id: '1', notes: '', starred: false, source: 'own', link: null })]);
});
it('refuses a fourth star, and a finished task holds none', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((title) => addTask(db, { title }, now));
  for (const t of [a, b, c]) setTaskStarred(db, t.id, true);
  expect(() => setTaskStarred(db, d.id, true)).toThrow('You have three starred tasks already. Take a star off one first.');
  setTaskDone(db, a.id, true, now); setTaskStarred(db, d.id, true);
  setTaskDone(db, a.id, false, now);
  expect(listTasks(db).filter((t) => t.starred).map((t) => t.title).sort()).toEqual(['b', 'c', 'd']);
});
it('names what a task is linked to, and survives its removal', () => {
  db.run("INSERT INTO lab(id,title,content,source,created_at,updated_at) VALUES('l','Enzymes','{}','own','','')");
  const t = addTask(db, { title: 'Mix', link: { kind: 'lab', id: 'l' } }, now);
  expect(t.link).toEqual({ kind: 'lab', id: 'l', title: 'Enzymes' });
  db.run("DELETE FROM lab"); expect(listTasks(db)[0].link).toBeNull();
});
it('counts days across a clock change and a leap day', () => {
  expect(addDays('2027-03-13', 2)).toBe('2027-03-15'); expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  expect(localDate(new Date(2027, 0, 4, 23, 59))).toBe('2027-01-04');
});
it('has every starter file in the right shape, with different keys', () => {
  expect(schoolQuestions.map((q) => q.key)).toEqual([...SCHOOL_QUESTION_KEYS]);
  expect(safetySteps.map((s) => s.key)).toEqual(['sds', 'risks', 'actions', 'trial-run']);
  expect(starterLabs.map((l) => l.key)).toEqual(expect.arrayContaining(['cell-transport', 'enzymes', 'dna-extraction']));
  for (const l of starterLabs) starterLabSchema.parse(l); for (const c of starterChecklists) starterChecklistSchema.parse(c);
  expect(new Set(starterLabs.map((l) => l.key)).size).toBe(starterLabs.length);
});
it('accepts a half-written lab of her own', () => {
  expect(labRecordSchema.safeParse(blankLab('My lab')).success).toBe(true);
  expect(labRecordSchema.safeParse(blankLab('  ')).success).toBe(false);
});
```

- [ ] **Step 2: Run to see them fail.** Run: `npx vitest run src/shared src/main/repos src/main/content src/main/vault/migrations.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** A done task loses its star in `setTaskDone`, which is what makes the second test hold. Load labs with `import.meta.glob('./labs/*.json', { eager: true, import: 'default' })`.
- [ ] **Step 4: Run to see them pass,** then the whole unit suite. Expected: all passed.
- [ ] **Step 5: Commit** with the message `Tables for the day-one tools, and tasks with notes, stars and links`.

### Task F2: Places for the three tracks to plug in

**Files:**
- Create: `src/shared/contract/today.ts`, `library.ts`, `labs.ts`; `src/main/day.ts`; `src/main/features/context.ts`; `src/main/features/{today,library,labs}/index.ts`; `src/renderer/src/screens/Teaching.tsx`; `src/renderer/src/features/{today,library,labs,calculator}/` with the components named below, each a stub; `src/renderer/src/features/{today,library,labs,calculator}/style.css`
- Modify: `src/shared/ipc-contract.ts`, `src/shared/types.ts`, `src/main/index.ts`, `src/main/settings.ts`, `src/main/test-hooks.ts`, `src/preload/index.ts`, `src/renderer/src/App.tsx`, `routes.ts`, `screens/Settings.tsx`, `e2e/fixtures.ts`
- Test: `src/main/day.test.ts`, `e2e/teaching.spec.ts`

**Interfaces:**
- Consumes: F1.
- Produces:

```ts
// main/features/context.ts
interface FeatureContext {
  vault: Vault; settings: SettingsStore; clock: Clock; paths: Paths; printer: Printer;     // printer: stub until F3
  backups: Pick<Backups, 'status'>;
  /** After every unlock and whenever the local date changes while unlocked. Runs before Today is asked for. */
  onDay(fn: (today: string) => void): void;
  mainWindow(): BrowserWindow | null;
  openMainWindow(): void;
}
// each feature's index.ts
function registerToday(ctx: FeatureContext): void;  function registerLibrary(ctx: FeatureContext): void;  function registerLabs(ctx: FeatureContext): void;

// main/day.ts
class DayWatch { constructor(o: { now(): Date; isUnlocked(): boolean; pollMs?: number }); onDay(fn): void; unlocked(): void; start(): void; stop(): void }

// shared/types.ts: Settings gains  reminderTime: string | null   ('HH:MM', default '07:30', null is off)
// shared/ipc-contract.ts
interface IpcInvoke extends TodayInvoke, LibraryInvoke, LabsInvoke { /* the existing ones */ }   // each contract file also exports its channel list, spread into INVOKE_CHANNELS
interface ThBridge { /* as before */ pathsOf(files: File[]): string[] }                          // webUtils.getPathForFile, in the preload

// test-hooks.ts gains: setNow(iso: string | null): void; openedPaths: string[]; previewedPaths: string[];
//   pdfs: { title: string; base64: string; to: 'printer' | 'file' }[]; notifications: { title: string; body: string }[]
// e2e/fixtures.ts gains: goTo(page, label: string); setNow(app, iso); lastPdfText(app): Promise<string>   // reads test hook pdfs with unpdf
// routes.ts gains: usePaletteCommands stays; useAddPaletteCommands(commands: PaletteCommand[]): void registers while mounted
```

The channels, all `requiresUnlocked`:

```ts
// contract/today.ts
interface TodayView { topThree: Task[]; due: Task[]; prep: Task[]; later: Task[]; done: Task[];
  checklists: { id: string; title: string; done: number; total: number }[]; school: { answered: number; total: number };
  backup: { lastOkAt: string | null } | null }          // null: no warning
interface ChecklistTemplate { id; title; repeat: RepeatRule; items: string[]; draft: boolean; active: boolean }
interface Checklist { id; templateId: string | null; title; startedOn: string; closed: boolean; items: { id; text; done: boolean }[] }
interface SchoolDates { firstDay: string | null; lastDay: string | null; gradingPeriods: string[] }
'today:get': [void, TodayView];
'checklists:get': [void, { templates: ChecklistTemplate[]; open: Checklist[] }];
'checklists:history': [{ templateId: string }, Checklist[]];
'checklists:saveTemplate': [{ id: string | null; title: string; repeat: RepeatRule; items: string[] }, { id: string }];
'checklists:deleteTemplate': [{ id: string }, void];
'checklists:setActive': [{ id: string; active: boolean }, void];
'checklists:startNow': [{ templateId: string }, void];
'checklists:setItemDone': [{ itemId: string; done: boolean }, void];
'checklists:makeTask': [{ itemId: string; dueDate: string | null }, Task];
'schoolDates:get': [void, SchoolDates];  'schoolDates:set': [SchoolDates, void];
'school:get': [void, (SchoolQuestion & { answer: string })[]];  'school:setAnswer': [{ key: SchoolQuestion['key']; answer: string }, void];
'dataSummary:print': [{ to: 'printer' | 'file' }, { savedAs: string | null }];

// contract/library.ts
type MaterialKind = 'slides' | 'handout' | 'lab' | 'quiz' | 'reading' | 'other';
interface Material { id; name: string; path: string; kind: MaterialKind; bytes: number; modifiedMs: number }
interface Unit { id; courseId; name; missing: boolean; materials: Material[] }
interface LibraryView { available: boolean; courses: { id; name; units: Unit[] }[]; looseFiles: number }
interface SearchHit { materialId: string; unitId: string; name: string; unitName: string; snippet: string | null }   // null: matched by name
'library:get': [void, LibraryView];  'library:rescan': [void, void];
'library:addCourse': [{ name: string }, { id: string }];  'library:addUnit': [{ courseId: string; name: string }, { id: string }];
'library:forgetUnit': [{ id: string }, void];            // only for a unit whose folder is missing
'library:addFiles': [{ unitId: string; paths: string[] }, { added: number; refused: string[] }];
'library:setKind': [{ materialId: string; kind: MaterialKind }, void];
'library:open': [{ materialId: string }, void];  'library:preview': [{ materialId: string }, void];  'library:reveal': [{ materialId: string } | { unitId: string }, void];
'library:search': [{ text: string }, { hits: SearchHit[]; stillReading: number }];

// contract/labs.ts
type InquiryLevel = 'full' | 'questionOnly' | 'studentDesigned';
interface LabRun { id; labId; date: string; sections: number; groupsPerSection: number; sparePercent: number }
interface LabSummary { id; title; topic; drivingQuestion; periods: { min; max }; costPerGroup: number | null; equipment: string[]; unitId: string | null; unitName: string | null; verified: boolean; safetyDone: number }
interface Lab { id; content: LabContent; unitId: string | null; source: 'starter' | 'own' | 'claude'; verified: boolean; safety: Record<SafetyStep, string | null>; runs: LabRun[] }
'labs:list': [void, LabSummary[]];  'labs:get': [{ id: string }, Lab];
'labs:save': [{ id: string | null; content: LabContent; unitId: string | null }, { id: string; safetyReset: boolean }];
'labs:delete': [{ id: string }, void];  'labs:setVerified': [{ id: string; verified: boolean }, void];
'labs:confirmSafety': [{ id: string; step: SafetyStep; confirmed: boolean }, void];  'labs:safetySteps': [void, { key: SafetyStep; title: string; detail: string }[]];
'labs:equipment': [void, { name: string; owned: boolean }[]];  'labs:setOwned': [{ name: string; owned: boolean }, void];
'labs:planRun': [{ labId: string; date: string; sections: number; groupsPerSection: number; sparePercent: number }, LabRun];
'labs:moveRun': [{ runId: string; date: string }, void];  'labs:deleteRun': [{ runId: string }, void];
'labs:print': [{ labId: string; what: 'handout'; level: InquiryLevel; to: 'printer' | 'file' } | { labId: string; what: 'notes'; to: 'printer' | 'file' } | { runId: string; what: 'prep-sheet'; to: 'printer' | 'file' }, { savedAs: string | null }];
```

Renderer places, with who fills them:

| Route or slot | Component | Track |
|---|---|---|
| `/today` | `screens/Today` | A |
| `/today/checklists` | `features/today/Checklists` | A |
| `/school-setup` | `features/today/SchoolSetup` | A |
| Settings sections `School dates` and `Reminders` | `features/today/SchoolDatesPanel`, `ReminderPanel` | A |
| `/teaching/units/*` (where `/teaching` leads) | `features/library/Library` | B |
| `/teaching/calculator` | `features/calculator/Calculator` | B |
| `/teaching/labs/*` | `features/labs/Labs` | C |
| Mounted in the shell for the search box | `features/library/Palette`, `features/labs/Palette` | B, C |

`Teaching.tsx` shows three links, `Units`, `Labs` and `Solution calculator`, above its route. A stub screen is `Placeholder`; a stub slot renders nothing. `setNow` also makes `DayWatch` look at the date at once, and the clock is what every `ctx.clock` user sees.

- [ ] **Step 1: Write the failing tests**

```ts
it('tells of the day at every unlock and once at midnight, but not while locked', () => {
  watch.unlocked(); expect(days).toEqual(['2027-01-04']);
  now = new Date(2027, 0, 5, 0, 1); tick(); tick(); expect(days).toEqual(['2027-01-04', '2027-01-05']);
  locked = true; now = new Date(2027, 0, 6, 7, 0); tick(); expect(days).toHaveLength(2);
  locked = false; watch.unlocked(); expect(days.at(-1)).toBe('2027-01-06'); expect(days).toHaveLength(3);
});
// teaching.spec.ts
test('Teaching opens on units and leads to labs and the calculator', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { page } = ctx;
  await goTo(page, 'Teaching');
  await expect(page.getByRole('link', { name: 'Units' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Labs' }).click(); await expect(page).toHaveURL(/#\/teaching\/labs/);
  await page.getByRole('link', { name: 'Solution calculator' }).click(); await expect(page).toHaveURL(/#\/teaching\/calculator/);
  await expect(page.getByRole('link', { name: 'Teaching', exact: true })).toHaveAttribute('aria-current', 'page');
});
```

Add to `settings.test.ts`: an old file without `reminderTime` gives `'07:30'`; `null` is kept; `'7:30'` and `'25:00'` are refused by the patch schema.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** One listener that throws in `onDay` is logged and does not stop the others.
- [ ] **Step 4: Run to see them pass,** then `npm run typecheck`. Expected: all passed.
- [ ] **Step 5: Commit** with the message `Channels, screens and day changes for the day-one tools`.

### Task F3: Printing

**Files:**
- Create: `src/main/printing/html.ts`, `src/main/printing/printer.ts`
- Modify: `src/main/security/app-protocol.ts`, `src/main/index.ts`, `package.json` (add `unpdf` 3.1.1 and `fflate` 0.8.4 now, so that no track touches the lock file)
- Test: `src/main/printing/html.test.ts`, `src/main/security/app-protocol.test.ts`, `e2e/printing.spec.ts`

**Interfaces:**
- Produces:

```ts
class SafeHtml { readonly text: string }                                     // only html`` and styles() make one
function html(parts: TemplateStringsArray, ...values: (string | number | null | SafeHtml | SafeHtml[])[]): SafeHtml;   // escapes & < > " ' in everything that is not SafeHtml; null is empty
interface PrintDoc { title: string; body: SafeHtml; landscape?: boolean }
class Printer {
  pdf(doc: PrintDoc): Promise<Buffer>;                                       // US Letter, 0.6 inch margins, page numbers in the footer
  output(doc: PrintDoc, to: 'printer' | 'file'): Promise<{ savedAs: string | null }>;   // print window, or a save window that suggests `${title}.pdf`; null if she cancels
}
```

A document becomes a page served once at `app://bundle/print/<random id>` with the policy `default-src 'none'; style-src 'unsafe-inline'; img-src data:`, shown in a hidden window without JavaScript, without a preload and sandboxed. The window is destroyed afterwards, also after an error. One shared print style: black on white, system font, 11 point, headings that stay with what follows, table rows that do not split. Under test, `output` opens no window for her: it adds the PDF to `testHooks.pdfs` and returns `{ savedAs: null }`. Checked on 2027-01-01 here: such a page gives a PDF, and `unpdf` reads its text back, accents included.

- [ ] **Step 1: Write the failing tests**

```ts
it('escapes what people type, and keeps markup of its own', () => {
  const rows = ['<b>', `"A" & 'B'`].map((t) => html`<li>${t}</li>`);
  expect(html`<ul>${rows}</ul>${null}`.text).toBe('<ul><li>&lt;b&gt;</li><li>&quot;A&quot; &amp; &#39;B&#39;</li></ul>');
});
it('serves a print page once and under its own policy', async () => {
  const first = await get('app://bundle/print/' + id); expect(first.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
  expect((await get('app://bundle/print/' + id)).status).toBe(404);
});
```

`e2e/printing.spec.ts` calls the printer through a small test-only hook `testHooks.printSample()`, and checks that the PDF's text holds `Café & <b>` exactly, that it has the two pages its content needs, and that `BrowserWindow.getAllWindows()` has one window afterwards.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** A failed print throws `PlainError('Printing did not work. Please try again.')`. Closing the print window is not a failure; share the cancel check with `print:window`.
- [ ] **Step 4: Run the whole suite, including the packaged app.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Printing and saving as PDF`, push the milestone branch, and tell the tracks to start.

### Task F4: Split the start-up file

Runs beside the tracks. `src/main/index.ts` has grown past what one file should hold. Move the timing of backups (`keepBackups`) and the lock before quitting, with the flags for the save status, into modules of their own. Behaviour does not change, and every existing test passes as it is.

### Task F5: A new recovery code

Runs beside the tracks. Settings, Security gets `Make a new recovery code`, behind the passcode: it shows the new code once, with Print and the same tick box as first run, and says `Keep your old code until you see "New recovery code saved." After that it no longer works here, but backups you already have still need it, or the passcode you had then.` The printed sheet carries the date. Nothing changes until she ticks the box and finishes.

---

## Track A: Today

### Task A1: The Today screen

**Files:** Create `src/main/features/today/today.ts`, `src/renderer/src/features/today/TaskRow.tsx`, `TaskEditor.tsx`. Modify `features/today/index.ts`, `screens/Today.tsx`. Test: `today.test.ts`, `e2e/today.spec.ts`.

**Interfaces:**
- Consumes: `listTasks`, `setTaskStarred`, `updateTask`, `ctx.backups.status()`, `ctx.clock`, `'today:get'`.
- Produces: `function buildToday(db: Db, o: { today: string; now: Date; lastBackupOkAt: string | null }): TodayView`

Each open task is in exactly one list. `topThree`: starred ones by due date, then filled from tasks due today or overdue, oldest first. `prep`: open `lab-prep` tasks not already above, the next five by date. `due`: other tasks due today or overdue. `later`: the rest that are open, in `listTasks` order. `done`: the 20 finished last. `backup` is set when `lastBackupOkAt` is null or more than 72 hours before `now`. `checklists` has open checklists with something left to do. `school` counts answers that are not blank.

Section headings: `Top three`, `Due`, `Lab prep`, `Checklists`, `All other tasks`, `Done` (closed until clicked). An empty section is not shown, except `Top three`, which says `Star a task to keep it here.` A prep row shows the weekday and the lab's title, as in the sketch in spec section 9. `New school` is shown among the checklists as `5 of 14` and leads to School setup until all are answered. The backup line reads `The last backup is more than three days old.` and leads to Settings. Clicking a task's title opens its editor in place: title, due date, notes, and a link to a unit or lab chosen from one list. The star is a toggle button labelled `Star <title>`. The count of Claude drafts arrives with Milestone 3.

- [ ] **Step 1: Write the failing tests**

```ts
it('puts each task in one place', () => {
  const today = '2027-01-08';
  add('overdue', '2027-01-06'); add('today', today); add('tomorrow', '2027-01-09'); add('undated', null);
  star(add('starred', null)); add('due too', today); addPrep('mix peroxide', '2027-01-09');
  const v = buildToday(db, { today, now, lastBackupOkAt: now.toISOString() });
  expect(titles(v.topThree)).toEqual(['starred', 'overdue', 'today']);
  expect(titles(v.due)).toEqual(['due too']); expect(titles(v.prep)).toEqual(['mix peroxide']);
  expect(titles(v.later)).toEqual(['tomorrow', 'undated']); expect(v.backup).toBeNull();
});
it('warns about a backup only after three full days', () => {
  const at = (hours: number) => buildToday(db, { today: '2027-01-08', now, lastBackupOkAt: new Date(now.getTime() - hours * 3_600_000).toISOString() }).backup;
  expect(at(72)).toBeNull(); expect(at(73)).not.toBeNull();
});
```

`e2e/today.spec.ts`: keep Milestone 0's tests, with the three that replace `tasks:list` now replacing `today:get`. Add one that gives a task a due date and a note in the editor, stars it, sees it under `Top three`, locks, unlocks and sees it there again; and one that uses `setNow` to cross midnight and sees a task move from `All other tasks` to `Top three`.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** Today asks again when any of `task`, `lab`, `unit`, `checklist`, `school_answer` or `day` changes; `registerToday` broadcasts `data:changed` with `['day']` from `onDay`, and after `backup:changed` the query repeats through `alsoOn`. Focus stays on the same task when it moves between sections.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Today: top three, due, lab prep and everything else`.

### Task A2: Repeating checklists and school dates

**Files:** Create `src/shared/today/repeat.ts`, `src/main/features/today/checklists.ts`, `src/renderer/src/features/today/Checklists.tsx`, `SchoolDatesPanel.tsx`. Test: `repeat.test.ts`, `checklists.test.ts`, `e2e/checklists.spec.ts`.

**Interfaces:**
- Produces:

```ts
function latestStart(rule: RepeatRule, today: string, dates: SchoolDates): string | null;   // the newest start on or before today
function seedChecklists(db: Db, starters: StarterChecklist[], now: Date): void;             // all with draft = 1 and active_since null
function startDueChecklists(db: Db, today: string, now: Date): number;                       // how many were started
```

`year-start` begins 14 days before `firstDay`, `year-end` 14 days before `lastDay`, since that work comes before the day itself. Turning a weekly or monthly checklist on starts it at once; the others wait for their date. `Start now` is always there. A new one starts when `latestStart` is later than the newest one's `started_on`, or, if there is none, not before `active_since`. Starting one closes the one before it, done or not, and history keeps it. Editing a template changes the next one started, not the one in use, and takes the draft mark off. A starter shows `Draft, not yet verified by you.` School dates with a last day before the first, or two equal grading periods, are refused with a sentence.

- [ ] **Step 1: Write the failing tests**

```ts
const none = { firstDay: null, lastDay: null, gradingPeriods: [] };
it.each([
  [{ kind: 'weekly', weekday: 1 }, '2027-01-06', '2027-01-04'], [{ kind: 'weekly', weekday: 1 }, '2027-01-04', '2027-01-04'],
  [{ kind: 'monthly', day: 31 }, '2027-02-28', '2027-02-28'], [{ kind: 'monthly', day: 31 }, '2027-02-27', '2027-01-31'],
  [{ kind: 'manual' }, '2027-01-06', null], [{ kind: 'year-end' }, '2027-05-28', null],
] as const)('%j on %s starts %s', (rule, today, start) => expect(latestStart(rule, today, none)).toBe(start));
it('uses the dates she typed', () => {
  const dates = { firstDay: '2026-08-17', lastDay: '2027-06-11', gradingPeriods: ['2027-01-25', '2026-11-02'] };
  expect(latestStart({ kind: 'year-end' }, '2027-05-28', dates)).toBe('2027-05-28');
  expect(latestStart({ kind: 'year-end' }, '2027-05-27', dates)).toBeNull();
  expect(latestStart({ kind: 'grading-period' }, '2027-01-06', dates)).toBe('2026-11-02');
});
it('starts one checklist after weeks away, and keeps the old one', () => {
  activate(weeklyOnMonday, '2027-01-06'); tickFirstItem();
  expect(startDueChecklists(db, '2027-01-10', now)).toBe(0);
  expect(startDueChecklists(db, '2027-02-03', now)).toBe(1); expect(startDueChecklists(db, '2027-02-03', now)).toBe(0);
  expect(open(db).map((c) => c.startedOn)).toEqual(['2027-02-01']);
  expect(history(db)[0]).toMatchObject({ startedOn: '2027-01-06', closed: true });
});
it('does not bring back a starter she deleted', () => { seedChecklists(db, starters, now); deleteTemplate(db, first(db)); seedChecklists(db, starters, now); expect(templates(db)).toHaveLength(starters.length - 1); });
```

End to end: turn on a starter, see it on Today with `0 of N`, tick an item, `setNow` to the next week and see it start again with the old one under `Earlier`; turn an item into a task with `Make a task`, which has source `checklist`.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** `seedChecklists` and `startDueChecklists` run from `onDay`, and write only if they have something to add, so that an unlock alone is not a change.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Repeating checklists and school dates`.

### Task A3: School setup checklist

**Files:** Create `src/main/features/today/school.ts`, `src/renderer/src/features/today/SchoolSetup.tsx`. Test: `school.test.ts`, `e2e/school-setup.spec.ts`.

Shows the 14 questions in order, each with `Why it matters`, `What it switches on` and an answer field (up to 5,000 characters). An answer saves when she leaves the field, and 800 ms after she stops typing. A blank answer counts as not answered. The screen says `Write about the school here, not about students.` and shows `5 of 14 answered`.

- [ ] **Step 1: Write the failing tests.** Unit: an unknown key is refused; clearing an answer removes its row; the count ignores spaces. End to end: type an answer, press `Lock` at once, unlock, and the answer is there; Today shows `1 of 14`.
- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** To make the lock test hold, the field saves on every pause and the screen sends what is unsaved when it is taken off the page and before `vault:lock` from the window. A lock from the menu can lose at most the last 800 ms of typing; say so in the ledger.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `School setup checklist`.

### Task A4: Data-handling summary

**Files:** Create `src/main/features/today/data-summary.ts`. Modify `SchoolSetup.tsx` (a section `For whoever approves apps at your school`, with `Print` and `Save as PDF`). Test: `data-summary.test.ts`, `e2e/school-setup.spec.ts`.

**Interfaces:** Consumes `html`, `Printer.output`. Produces `function dataSummary(o: { version: string; date: string }): PrintDoc`.

One page, plain language, true of the build it ships with. It says: what the app stores (tasks, checklists, school notes, labs, an index of teaching files) and that this version has no student records; where (this Mac only, in an encrypted file; teaching files stay ordinary files in a folder she chose); AES-256-GCM, a passcode of at least six characters and a recovery code; encrypted daily backups in a folder she chose; that it makes no network connections, so no account, telemetry or update check; that links she clicks open in her browser; that an export she makes herself is not encrypted; that the Claude hand-off is not in this version, and that when it comes its requests are files she hands over herself, holding teaching topics, class length, equipment, budget and materials she picks, and no student information; and that the source code is public. It names no person and no school.

- [ ] **Step 1: Write the failing tests.** The PDF has one page. Its text contains `AES-256-GCM`, `no network connections`, `no student records` and the version. Every claim with a number is checked against the code's own constant (`MIN_PASSCODE_LENGTH`).
- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `One-page data-handling summary`.

### Task A5: Daily reminder

**Files:** Create `src/main/features/today/reminders.ts`, `src/renderer/src/features/today/ReminderPanel.tsx`. Test: `reminders.test.ts`, `e2e/reminders.spec.ts`.

**Interfaces:**
- Produces:

```ts
function dueOn(db: Db, date: string): { count: number; first: string | null };      // open tasks due that day, then checklists starting that day
function dueDates(db: Db, from: string, days: number): Set<string>;                 // kept in memory for while the vault is locked; holds dates only
function reminderText(due: { count: number; first: string | null } | 'locked'): string;
class Reminders { constructor(o: { now(): Date; getTime(): string | null; whatIsDue(today: string): { count: number; first: string | null } | 'locked' | null; show(text: string): void; pollMs?: number }); start(): void; stop(): void }
```

It shows one notification when the set time passes between two looks at the clock on the same day, which also covers a Mac that slept through it. Opening the app later than the time shows none. While locked it knows only the dates it held from the last unlock; if the app was never unlocked since it started, it shows nothing. Texts: `1 thing is due today: Order yeast`, `3 things are due today. First: Order yeast`, and locked `Something is due today. Open Teacher's Helper to see it.` A click opens the window. Settings has a time field and an off switch.

- [ ] **Step 1: Write the failing tests**

```ts
it('reminds once, also after sleeping through the time', () => {
  at(7, 0); look(); expect(shown).toEqual([]); at(8, 10); look(); look(); expect(shown).toHaveLength(1);
  time = '09:00'; at(9, 1); look(); expect(shown).toHaveLength(1);
});
it('says nothing when opened after the time, when nothing is due, or when off', () => { /* three cases, each expect(shown).toEqual([]) */ });
it('names nothing while locked', () => { due = 'locked'; at(7, 0); look(); at(7, 30); look(); expect(shown).toEqual(["Something is due today. Open Teacher's Helper to see it."]); });
```

End to end with `setNow`: unlocked and then locked, read `testHooks.notifications`.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** Use Electron's `Notification`; if `Notification.isSupported()` is false, log once.
- [ ] **Step 4: Run to see them pass,** then lint, type check, unit tests and the track's end-to-end files. Expected: all passed.
- [ ] **Step 5: Commit** with the message `Daily reminder`.

---

## Track B: Library and calculator

### Task B1: Solution calculator

**Files:** Create `src/shared/calc/solutions.ts`, `src/renderer/src/features/calculator/Calculator.tsx`. Test: `solutions.test.ts`, `e2e/calculator.spec.ts`.

**Interfaces:**
- Produces:

```ts
type Recipe = { totalMl: number; lines: string[] };
type Batch = { mlPerGroup: number; groups: number; sections: number; sparePercent: number };
function totalMl(batch: Batch): number;
function dilution(stock: number, target: number, batch: Batch): Recipe;                 // same unit for both, % or M
function percentWeight(percent: number, batch: Batch): Recipe;                          // grams in 100 mL
function percentVolume(percent: number, batch: Batch): Recipe;
function molar(molarity: number, gramsPerMole: number, batch: Batch): Recipe;
function amount(value: number, unit: 'mL' | 'g'): string;                               // at most 2 decimals, L from 1000 mL, kg from 1000 g
```

Recipes say to add solvent up to the final volume for the last three, never to add a fixed volume of water. Round to nine decimals before formatting, so that 2200.0000000000005 is 2200. A target above the stock, zero, a negative number or a blank field gives a sentence and no recipe. The screen warns `Add acid to water, never water to acid.` on every recipe, and shows the total for one group as well as for all.

- [ ] **Step 1: Write the failing tests**

```ts
const batch = { mlPerGroup: 50, groups: 8, sections: 5, sparePercent: 10 };
it('makes the four kinds', () => {
  expect(totalMl(batch)).toBe(2200);
  expect(dilution(3, 1.5, batch).lines).toEqual(['Measure 1.1 L of the 3 stock.', 'Add 1.1 L of water to make 2.2 L.']);
  expect(percentWeight(0.9, batch).lines).toEqual(['Weigh 19.8 g of the solid.', 'Dissolve it in less water than you need, then add water to 2.2 L.']);
  expect(percentVolume(70, batch).lines[0]).toBe('Measure 1.54 L of the liquid.');
  expect(molar(1, 58.44, batch).lines[0]).toBe('Weigh 128.57 g of the solid.');
});
it('refuses what cannot be made', () => { expect(() => dilution(3, 5, batch)).toThrow('The stock is weaker than what you want to make.'); });
```

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** The unit of a dilution (`%` or `M`) is chosen on the screen and printed after the stock number there.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Solution calculator`.

### Task B2: Courses and units as folders

**Files:** Create `src/main/features/library/scan.ts`, `sync.ts`, `src/shared/library/kinds.ts`, `src/renderer/src/features/library/Library.tsx`, `UnitScreen.tsx`, `Palette.tsx`. Test: `scan.test.ts`, `sync.test.ts`, `kinds.test.ts`, `e2e/library.spec.ts`.

**Interfaces:**
- Produces:

```ts
interface FoundUnit { folder: string; files: { path: string; bytes: number; modifiedMs: number }[] }   // path inside the unit, with '/'
interface Found { courses: { folder: string; units: FoundUnit[] }[]; looseFiles: number }
function scanLibrary(dir: string): Promise<Found | null>;       // null: the folder cannot be read. Skips hidden files and links. Names are NFC.
function syncLibrary(db: Db, found: Found): boolean;            // true if anything changed
function folderName(name: string): string;                      // what a course or unit name becomes on disk
function guessKind(fileName: string): MaterialKind;
```

`<library>/<course>/<unit>/…`. A folder made in Finder becomes a course or unit by itself. A unit whose folder is gone, where one new folder in the same course holds the same files (names and sizes), was renamed: it keeps its id. Otherwise it stays, marked missing, with `Forget this unit`; its labs and tasks stay linked. A file that was renamed (same size and time) keeps its id and kind. Files directly in the library or in a course folder are counted in `looseFiles`: `3 files are not in a unit folder yet. Move them into one in Finder to see them here.` `folderName` takes out `/ \ : * ? " < > |`, control characters and leading dots, and keeps 80 characters; an empty result is refused. Two names that give one folder are refused with `There is already a folder with that name.`

Rescans: at unlock, when the library folder changes (`fs.watch`, recursive, 500 ms after the last change), when the window gets focus, and on `library:rescan`. Only one runs at a time. The screen says `This folder is for teaching materials, not student work.`

- [ ] **Step 1: Write the failing tests**

```ts
it('keeps everything when the library folder cannot be found', async () => {
  syncLibrary(db, (await scanLibrary(dir))!); rmSync(dir, { recursive: true });
  expect(await scanLibrary(dir)).toBeNull();          // and the handler then does not call syncLibrary
});
it('follows a unit and a file renamed in Finder', () => {
  syncLibrary(db, tree({ Biology: { Enzymes: ['notes.pdf', 'Lab.docx'] } })); const before = units(db)[0]; setKind(db, 'notes.pdf', 'reading');
  expect(syncLibrary(db, tree({ Biology: { 'Unit 3 Enzymes': ['notes.pdf', 'Lab.docx'] } }))).toBe(true);
  expect(units(db)).toEqual([{ ...before, name: 'Unit 3 Enzymes', folder: 'Unit 3 Enzymes' }]); expect(kind(db, 'notes.pdf')).toBe('reading');
});
it('marks a vanished unit as missing, and changes nothing the second time', () => { /* missing = 1, lab.unit_id kept, second syncLibrary returns false */ });
it('reads an accent stored the Mac way as the same name', async () => { mkdirSync(join(dir, 'Biology', 'Ge\u0301ne\u0301tique'), { recursive: true }); expect((await scanLibrary(dir))!.courses[0].units[0].folder).toBe('G\u00e9n\u00e9tique'); });
it.each([['Syllabus.pdf', 'other'], ['collaboration.docx', 'other'], ['Enzyme_Lab_v2.docx', 'lab'], ['Lab 3.pptx', 'slides'], ['unit test.pdf', 'quiz'], ['Worksheet1.pdf', 'handout'], ['Chapter 4.pdf', 'reading']] as const)('%s is %s', (n, k) => expect(guessKind(n)).toBe(k));
```

End to end: add a course and a unit, find both folders on disk, put a file in with Node, and see it on the unit page without clicking anything.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** Accents: keep the name as the disk gives it for opening files where NFC and the disk differ; look the folder up by comparing NFC forms. `Palette` adds each unit to the search box with `useAddPaletteCommands`.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Courses and units follow the library folder`.

### Task B3: Adding and opening files

**Files:** Create `src/main/features/library/add-files.ts`, `open.ts`. Modify `UnitScreen.tsx`. Test: `add-files.test.ts`, `open.test.ts`, `e2e/library-files.spec.ts`.

**Interfaces:**
- Produces:

```ts
function addFiles(unitDir: string, sources: string[]): Promise<{ added: number; refused: string[] }>;
function materialPath(libraryDir: string, m: { courseFolder: string; unitFolder: string; path: string }): Promise<string>;   // throws PlainError if it is gone or leads outside the library
function mayOpen(path: string): boolean;
```

Dropping files or folders anywhere on a unit page copies them in; `Add files…` is an `<input type="file" multiple>` that does the same by keyboard. A folder is copied with what is in it. A name that is taken becomes `notes (2).pdf`. Links and hidden files are left out. A file already in this unit's folder is left where it is. Anything that could not be copied is named: `These could not be added: …`. The kind is a menu in each row. Enter or a double click opens with `shell.openPath`, Space shows Quick Look with `win.previewFile` (off the Mac, Space opens). `mayOpen` is false for programs and scripts (`.app .command .sh .zsh .terminal .workflow .scpt .pkg .dmg .jar .js .py .exe .bat .cmd .ps1 .msi .vbs`, or any file marked executable on the Mac without a document extension): these are shown in Finder instead.

- [ ] **Step 1: Write the failing tests**

```ts
it('never overwrites, and leaves the original alone', async () => {
  write(unitDir, 'notes.pdf', 'old'); write(src, 'notes.pdf', 'new');
  expect(await addFiles(unitDir, [join(src, 'notes.pdf')])).toEqual({ added: 1, refused: [] });
  expect(read(unitDir, 'notes.pdf')).toBe('old'); expect(read(unitDir, 'notes (2).pdf')).toBe('new'); expect(read(src, 'notes.pdf')).toBe('new');
});
it('goes on after one that cannot be copied', async () => { expect(await addFiles(unitDir, [join(src, 'gone.pdf'), join(src, 'notes.pdf')])).toEqual({ added: 1, refused: ['gone.pdf'] }); });
it('will not follow a link out of the library', async () => { symlinkSync('/etc/hosts', join(unitDir, 'x.txt')); await expect(materialPath(libraryDir, at('x.txt'))).rejects.toThrow(); });
```

End to end: add two files with `setInputFiles`, change a kind, rescan and see the kind kept; open one and preview one, read from `testHooks`; try a `.command` file and find it in `revealCalls` (there since Milestone 0), not `openedPaths`.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** Copy to a hidden temporary name beside the target, then rename, so that a rescan never lists half a file.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Add, open and preview files in a unit`.

### Task B4: Reading the text inside files

**Files:** Create `src/main/features/library/extract.ts`, `index-worker.ts`, `index-client.ts`, `src/shared/library/match.ts`. Test: `extract.test.ts`, `match.test.ts`, `index-client.test.ts`; sample files under `src/main/features/library/samples/` made by a small script kept beside them.

**Interfaces:**
- Produces:

```ts
function extractText(path: string): Promise<string | null>;     // null: a type it does not read. .pdf .docx .pptx .txt .md .csv .html .htm
function plain(text: string): string;                            // lower case, accents off, curly quotes straight, soft hyphens out, words split over a line joined, spaces single
interface Doc { key: string; name: string; text: string }
function find(docs: Doc[], query: string, limit: number): { key: string; snippet: string | null }[];
class LibraryIndex { constructor(o: { dir: string; fork(): UtilityProcess; timeoutMs?: number }); update(files: { key: string; path: string; name: string; bytes: number; modifiedMs: number }[]): void;
  search(query: string, limit: number): Promise<{ key: string; snippet: string | null }[]>; remaining(): number; stop(): void }
```

`find` needs every word of the query in the name or the text. The whole phrase in the name comes first, then the phrase in the text, then the words apart. A snippet is about 120 characters around the first match, from the original text. Work happens in an Electron `utilityProcess` made from `index-worker.ts` with electron-vite's `?modulePath` import. Each file's text, up to 2 million characters, is kept in `<userData>/library-index/<hash of its key>.json` with its size and time, and read again only when those change. Files no longer in the library are removed from there. A file that fails, takes longer than 30 seconds, or ends the process is marked as read by name only, the process is started again and the next file follows. Files over 200 MB are found by name only.

- [ ] **Step 1: Write the failing tests**

```ts
it('reads each type', async () => { for (const f of ['a.pdf', 'a.docx', 'a.pptx', 'a.txt', 'a.html']) expect(plain((await extractText(sample(f)))!), f).toContain('osmosis moves water across a membrane'); expect(await extractText(sample('a.png'))).toBeNull(); });
it('keeps words in different paragraphs, cells and slides apart, and drops markup', async () => { expect(plain((await extractText(sample('table.docx')))!)).toContain('tube one tube two'); expect(await extractText(sample('a.html'))).not.toMatch(/<|function/); });
it('finds a phrase before loose words, whatever the accents and quotes', () => {
  const docs = [doc('1', 'x.pdf', 'water moves by osmosis'), doc('2', 'y.pdf', 'The cell’s osmosis\n  moves water'), doc('3', 'Génétique.pdf', '')];
  expect(find(docs, 'osmosis moves water', 9).map((h) => h.key)).toEqual(['2', '1']); expect(find(docs, "cell's", 9)).toHaveLength(1); expect(find(docs, 'genetique', 9)).toEqual([{ key: '3', snippet: null }]); expect(find(docs, '  ', 9)).toEqual([]);
});
it('goes on after a file that hangs or ends the process', async () => { /* a fake process: file 1 never answers, file 2 exits, file 3 is found */ });
```

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** PDF with `unpdf`'s `extractText`. Word: `word/document.xml`, footnotes, headers; PowerPoint: slides and notes in order; both unzipped with `fflate`, which must refuse an entry over 100 MB unpacked.
- [ ] **Step 4: Run to see them pass,** and run the packaged app once to see that the worker starts from inside it. Expected: all passed.
- [ ] **Step 5: Commit** with the message `Read the text inside teaching files`.

### Task B5: Search screen

**Files:** Modify `features/library/index.ts`, `Library.tsx`. Create `SearchResults.tsx`. Test: `e2e/library-search.spec.ts`.

A search field above the units. Results show name, unit and snippet with the match marked up by splitting the text, never by inserting HTML. Enter opens the file, Space previews it, and the unit name leads to its page. While files are still being read: `Still reading 12 files. More may turn up.` The search box (⌘K) gets `Search inside files`, which opens this field with focus.

- [ ] **Step 1: Write the failing test.** The milestone's own scenario: file a PDF and a Word file into two units, search for a phrase that is only inside the Word file, see that one result with its snippet, open it, and find its path in `openedPaths`. Then change the file on disk and find the new phrase. Then damage the PDF on disk and still find it by name.
- [ ] **Step 2: Run to see it fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** The index gets the file list after every sync and is stopped at quit. Searches wait 150 ms after the last key.
- [ ] **Step 4: Run to see it pass,** then lint, type check, unit tests and the track's end-to-end files. Expected: all passed.
- [ ] **Step 5: Commit** with the message `Search inside teaching files`.

---

## Track C: Labs

### Task C1: Lab records

**Files:** Create `src/main/features/labs/labs.ts`, `src/renderer/src/features/labs/Labs.tsx`, `LabPage.tsx`, `LabEditor.tsx`, `Palette.tsx`. Test: `labs.test.ts`, `e2e/labs.spec.ts`.

**Interfaces:**
- Produces:

```ts
function seedLabs(db: Db, starters: StarterLab[], now: Date): void;       // source 'starter', not verified
function saveLab(db: Db, input: { id: string | null; content: LabContent; unitId: string | null }, now: Date): { id: string; safetyReset: boolean };
function getLab(db: Db, id: string): Lab;  function listLabs(db: Db): LabSummary[];  function deleteLab(db: Db, id: string): void;
```

The list shows title, topic, question, periods and, where it applies, `Draft, not yet verified by you.` and `Safety check 2 of 4`. The page shows the whole lab with the procedure at the level she picks. The editor has every field of `LabContent`, lists that grow and shrink by keyboard, and `Save` and `Cancel`; leaving with changes asks first. Her own new lab starts from `blankLab` with source `own` and is verified from the start. `I have read this lab and it suits my class` verifies a starter lab. Saving with a change to `materials`, `equipment`, `procedures` or `hazards` removes all four safety confirmations and says `The safety check starts over, because the lab changed.` Other changes do not.

- [ ] **Step 1: Write the failing tests**

```ts
it.each([['teacherNotes', 'x', false], ['title', 'New', false], ['materials', [], true], ['hazards', [], true]] as const)('a change to %s resets the check: %s', (field, value, reset) => {
  const id = addLab(db); confirmAll(db, id); const { content } = getLab(db, id);
  expect(saveLab(db, { id, content: { ...content, [field]: value }, unitId: null }, now).safetyReset).toBe(reset);
  expect(Object.values(getLab(db, id).safety).every(Boolean)).toBe(!reset);
});
it('does not reset for the same content in another key order', () => { /* saveLab with a reordered copy: safetyReset false */ });
it('adds starters once, also after one is deleted', () => { seedLabs(db, starters, now); deleteLab(db, listLabs(db)[0].id); seedLabs(db, starters, now); expect(listLabs(db)).toHaveLength(starters.length - 1); });
```

End to end: the enzyme lab is there and marked as a draft; edit its title and add a material; lock, unlock, and both are there.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** Compare with `isDeepStrictEqual`. `seedLabs` runs from `onDay` and writes only if there is something to add. `labs:save` checks with `labRecordSchema`.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Lab records with the starter labs`.

### Task C2: Lab finder and equipment

**Files:** Create `src/shared/labs/find.ts`, `src/renderer/src/features/labs/Finder.tsx`, `Equipment.tsx`. Test: `find.test.ts`, `e2e/labs-finder.spec.ts`.

**Interfaces:** Produces `function findLabs(labs: LabSummary[], f: { unitId?: string; topic?: string; maxPeriods?: number; maxCost?: number; onlyOwned?: Set<string> }): { lab: LabSummary; missing: string[] }[]`

`maxPeriods` compares with the lab's smallest number of periods. A lab without a known cost stays in when a cost is set, and shows `cost not known`. `missing` lists equipment she has not ticked; `onlyOwned` leaves those labs out. Names are compared without regard to case or spaces at the ends. The equipment list is every name used in any lab, each with a box, plus names she ticked before.

- [ ] **Step 1: Write the failing tests.** One per rule above, and one that filters by two at once. End to end: tick what one starter lab needs, switch on `Only labs I have the equipment for`, and see that lab alone.
- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Lab finder and equipment list`.

### Task C3: Plan a run

**Files:** Create `src/shared/labs/scale.ts`, `src/main/features/labs/runs.ts`, `src/renderer/src/features/labs/PlanRun.tsx`. Test: `scale.test.ts`, `runs.test.ts`, `e2e/labs-run.spec.ts`.

**Interfaces:**
- Produces:

```ts
function scaleMaterials(lab: LabContent, run: { sections: number; groupsPerSection: number; sparePercent: number }): { name: string; total: number; text: string; note: string; sds: boolean }[];
function equipmentFor(lab: LabContent, groupsPerSection: number): { name: string; count: number; note: string }[];   // used again by each section, no spare, rounded up once per section, so 0.125 for eight groups is 1
function planRun(db: Db, input: Omit<LabRun, 'id'>, today: string, now: Date): LabRun;
function moveRun(db: Db, runId: string, date: string, today: string): void;  function deleteRun(db: Db, runId: string): void;
```

Spare applies to every material. `each` is rounded up after scaling. Each prep step becomes a task titled with the step's text, linked to the lab, with source `lab-prep`, due `daysBefore` days before the date; one that would already be past is due today. Moving a run moves only prep tasks that are not done. Deleting a run removes its tasks. A run has 1 to 20 sections, 1 to 30 groups and 0 to 100 percent spare; a date before today is refused.

- [ ] **Step 1: Write the failing tests**

```ts
const run = { sections: 5, groupsPerSection: 8, sparePercent: 10 };
it('scales by group, section and run, with spare', () => {
  expect(texts([m('Peroxide', 50, 'mL', 'group'), m('Potato', 0.25, 'each', 'group'), m('Ice', 500, 'g', 'section'), m('Soap', 30, 'mL', 'run')], run)).toEqual(['2.2 L', '11', '2.75 kg', '33 mL']);
});
it('shares equipment within a section', () => { expect(equipmentFor(withEquipment([['Hot plate', 0.125], ['Tray', 1]]), 9).map((e) => e.count)).toEqual([2, 9]); });
it('does not round up because of how computers add', () => { expect(texts([m('Egg', 1, 'each', 'group')], { sections: 1, groupsPerSection: 20, sparePercent: 10 })).toEqual(['22']); });
it('dates prep back from the lab, never in the past, and moves what is not done', () => {
  const r = planRun(db, { labId, date: '2027-01-14', sections: 1, groupsPerSection: 8, sparePercent: 10 }, '2027-01-08', now);   // steps 7, 1 and 0 days before
  expect(prepDates(db)).toEqual(['2027-01-08', '2027-01-13', '2027-01-14']);
  finish(db, '2027-01-08'); moveRun(db, r.id, '2027-01-21', '2027-01-08'); expect(prepDates(db)).toEqual(['2027-01-08', '2027-01-20', '2027-01-21']);
  deleteRun(db, r.id); expect(prepDates(db)).toEqual([]);
});
```

End to end: plan the enzyme lab for next week, see amounts change as the group count does, and read its prep tasks with `tasks:list`.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** Round to nine decimals before rounding up.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Plan a lab run with scaled materials and dated prep`.

### Task C4: Safety check, handouts and prep sheet

**Files:** Create `src/main/features/labs/safety.ts`, `documents.ts`, `src/renderer/src/features/labs/BeforeYouPrint.tsx`. Test: `safety.test.ts`, `documents.test.ts`, `e2e/labs-print.spec.ts`.

**Interfaces:**
- Consumes: `html`, `Printer.output`, `safetySteps`, `scaleMaterials`, `equipmentFor`.
- Produces:

```ts
function confirmSafety(db: Db, labId: string, step: SafetyStep, confirmed: boolean, now: Date): void;
function assertPrintable(lab: Lab): void;            // throws PlainError unless verified and all four steps are confirmed
function handout(lab: LabContent, level: InquiryLevel): PrintDoc;  function teacherNotes(lab: Lab): PrintDoc;  function prepSheet(lab: LabContent, run: LabRun): PrintDoc;
```

The panel `Before you print` holds the reading step (`I have read this lab and it suits my class`) and the four steps with their text from the starter content. The first lists the materials marked `sds`. The handout and the prep sheet need all five; until then their buttons are off and the panel says what is left. The teacher notes page can always be printed, because she needs it for the trial run; until the lab is verified it is headed `Draft, not yet verified by you.`

The handout has a line for name and date, question, materials for one group, `Stay safe` with every precaution, and the procedure. `full` adds numbered steps and the data tables. The other two leave room to plan and draw a table. Analysis questions follow with room to write. It never holds answers, teacher notes or cost. Teacher notes hold the steps, hazards, answers, notes and prep steps. The prep sheet holds the date, sections, groups, scaled materials, equipment and prep steps with dates, each with a box to tick.

- [ ] **Step 1: Write the failing tests**

```ts
it('needs every step, and the reading', () => {
  const id = addStarter(db); expect(() => assertPrintable(getLab(db, id))).toThrow('Finish the steps under Before you print first.');
  confirmAll(db, id); expect(() => assertPrintable(getLab(db, id))).toThrow(); verify(db, id); expect(() => assertPrintable(getLab(db, id))).not.toThrow();
  confirmSafety(db, id, 'trial-run', false, now); expect(() => assertPrintable(getLab(db, id))).toThrow();
});
it.each(['full', 'questionOnly', 'studentDesigned'] as const)('the %s handout has every precaution and no answer', (level) => {
  for (const { lab } of starterLabs) { const text = textOf(handout(lab, level)); for (const h of lab.hazards) expect(text).toContain(h.precaution); for (const q of lab.analysisQuestions) if (q.answer) expect(text).not.toContain(q.answer); }
});
```

End to end, the milestone's own scenario: with the steps not done, `labs:print` called straight from the page is refused and `testHooks.pdfs` stays empty; do the five steps; print; the PDF's text has the question; edit a material; printing is refused again.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** The handler reads the lab, calls `assertPrintable` and builds the document in one `vault.read`, so nothing can change in between.
- [ ] **Step 4: Run to see them pass.** Look once at each document made from the enzyme lab as an image: nothing cut off, no heading alone at the foot of a page. Expected: all passed.
- [ ] **Step 5: Commit** with the message `Safety check before printing; handouts, notes and prep sheet`.

### Task C5: Labs in the export

**Files:** Create `src/main/features/labs/markdown.ts`. Modify `src/main/vault/export-all.ts`. Test: `markdown.test.ts`, `export-all.test.ts`.

**Interfaces:** Produces `function labMarkdown(lab: Lab): { fileName: string; text: string }`. `exportAll` keeps its signature and also writes `labs/<title>.md`.

An unverified lab's file begins with `Draft, not yet verified by you.`, and a safety check that is not complete is stated. File names are made safe as `folderName` does, but without importing from Track B: keep a small function here, and J1 merges the two into one.

- [ ] **Step 1: Write the failing tests.** Two labs with the same title give two files; a title of `A/B: "test"` gives a usable name; a table cell with `|` stays in its cell; `fileCount` includes the labs; `README.txt` names the folder.
- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** Everything is still read from the database before the first `await`.
- [ ] **Step 4: Run to see them pass,** then lint, type check, unit tests and the track's end-to-end files. Expected: all passed.
- [ ] **Step 5: Commit** with the message `Labs as Markdown in the export`.

---

## Joining

### Task J1: The pieces together

**Files:** Modify whatever the joins need, `docs/handoff.md`. Create `e2e/day-one.spec.ts`. Merges: the three tracks, late starter labs, the trial kit branch.

- [ ] **Step 1: Write the failing test** `e2e/day-one.spec.ts`, which crosses all three tracks: add a course and unit; file a document and find it by a phrase inside; put the enzyme lab in that unit; plan it for a date; see its prep on Today with the lab's title; click through to the lab; try to print and be refused; find the unit and the lab in ⌘K; export, and find the lab's file.
- [ ] **Step 2: Join the tracks** as described under "Joining", one at a time.
- [ ] **Step 3: Put right what only shows when joined:** one `folderName`; task links that open a unit or lab; consistent wording and spacing across the new screens; keyboard order on each.
- [ ] **Step 4: Run the whole suite and the packaged app.** Expected: all passed.
- [ ] **Step 5: Commit,** push, and push the same commit to `mac-test/m1`. Expected from `scripts/wait-for-ci.sh mac-test/m1`: `test: success`, `mac: success`.

### Task J2: Mac checklist and version 0.2.0

**Files:** Create `docs/mac-checklist-m1.md`. Modify `package.json` (version `0.2.0`), `docs/install.md` if the update steps need it.

- [ ] **Step 1: Write the checklist,** each item with a yes/no box and a line for notes:

1. Installing over the earlier version: the tasks were still there.
2. Dropping files from Finder onto a unit; a new folder made in Finder shows up.
3. Opening a file, and Space for Quick Look.
4. Finding a file by a phrase inside it.
5. The print window for a handout, a prep sheet and the data-handling summary; Cancel; Save as PDF.
6. The permission question for notifications, a reminder at the set time, and one while locked.
7. Today after the Mac slept overnight.
8. Starter labs: anything wrong, unsafe or not how she would do it.
9. Prep that falls on a weekend: leave it there, or move it to Friday?
10. Checklists and school questions: what is missing, what is not useful.
11. Anything confusing, slow or wrong.

- [ ] **Step 2: Set the version, run the whole suite and the packaged app.** Expected: all passed.
- [ ] **Step 3: Commit,** then the whole-branch review, then "Finishing a milestone" in `docs/handoff.md`.

## If Monday is at risk

Cut in the order spec section 8 gives: first B4 and B5 (search inside files; files are still found by eye in their units), then the six later starter labs. Today, checklists, school setup and the calculator come first. Each track's tasks are in an order that leaves a working build whenever it stops.

## Choices made where the spec is silent

Copy these into the ledger when building starts.

- A starter lab needs her `I have read this lab` as well as the four safety steps before a handout prints. Spec section 4 asks for an approve step on every draft.
- Changes to equipment and hazards reset the safety check too, not only materials and procedure.
- The teacher notes page prints before the safety check is complete, marked as a draft, because the trial run needs it.
- Start-of-year and end-of-year checklists begin 14 days ahead of the date.
- Prep tasks keep their calendar date, also on a weekend. The checklist asks her.
- Search uses plain matching instead of MiniSearch: it finds exact phrases, which is what the milestone is judged by, and needs no extra package.
- The reminder is skipped on a day when the app is opened after the set time, since Today shows the same.
- While locked, the app keeps in memory the dates on which something is due, and nothing else. That is what lets it send the generic line.
