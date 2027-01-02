# Claude Hand-off (Milestone 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The teacher asks for a draft in the app, Claude makes it in her own account through the shared folder, and she reviews and approves it in the app. Five kinds: lab, rubric, lesson outline, slides, hooks and check-ins.

**Architecture:** The formats, the instructions of all five jobs, the checker and the skill exist (`src/main/handoff/`, `skill/`). A first wave adds the pieces that need no screen (N1 to N6). The foundation adds tables, channels and the engine: outbox, send, watch, import, clear (F1 to F3). Three tracks then build at the same time: Asking (A), Inbox with labs and rubrics (B), and Outlines, questions and slides (C). One session joins them (F4, J1, J2).

**Tech Stack:** As Milestone 1. No new dependency: PowerPoint files are written with `fflate`, which is already there.

**Spec:** `docs/superpowers/specs/2027-01-01-teachers-helper-design.md` (sections 3, 4, 5, 7, 8 "Milestone 3", 10 and 11). Overview: `docs/superpowers/plans/2027-01-01-build-plan.md`. What is already settled: "The Claude hand-off trial kit" and "The other Claude drafts" in `docs/handoff.md`.

## What the trial settled

On 2027-01-01 the teacher added the skill to her own Claude account, connected the folder and got a result file that passes the checker and the app's own schema. It was not a teacher account, and one lab took about 10 minutes. So:

- The folder is the main route in every text and screen. A normal chat is the second route, and stays complete: one file to attach, one file or text to bring back.
- The request and result formats stay at version 1. The skill she has installed must go on working: no new rule kinds, no new JSON Schema words, no change to the folder layout.
- Nothing may depend on the kind of plan. The spec assumed Claude for Teachers, where training is off. On Free, Pro and Max plans it is a setting of hers: `Help Improve our AI models` under Settings, then Privacy, as [Anthropic's page](https://privacy.claude.com/en/articles/12109829-how-do-i-change-my-model-improvement-privacy-settings) said on 2027-01-01. The app, the install page and the data-handling summary say so, and never say that training is off.
- Ten minutes is a wait to walk away from. The app says how long to expect, lets her go on working or close the window, and tells her when the draft is there (A1, B1). N6 looks for a faster way.
- The answer was long and careful: 25 steps, 2 data tables with up to 10 columns, 12 materials, a note of about 1,700 characters. Screens are built for that size, not for the small lab in `fixtures.ts`.

## Global Constraints

- Everything under Global Constraints in the Milestone 0, 1 and 2 plans still holds. The branch rule is under "Branches" below.
- **No student data in a request.** Code that builds, previews or sends a request cannot read a student table. The one thing taken from grading is the list of misconception topics, through `topic-labels.ts`, which reads `topic`, `kind` and `unit` of the comment bank and returns labels: no counts, no class names.
- Nothing is sent before she has had everything that goes in front of her: the button that sends is at the end of that page (A1).
- **Results are untrusted.** Nothing from the hand-off folder is run, opened or shown as anything but plain text. Sizes are limited before a file is read, links are not followed, and the job is read from the app's own copy and never from `request.json` in the folder.
- Only an approved draft becomes a lab, rubric, outline, question set or slide file. The main process does the approving, from the database.
- A lab from Claude arrives with `source` `claude`, not verified, with the safety check not done, whatever its text says. The print gates of Milestone 1 then apply as they are.
- The app deletes nothing in the hand-off folder but files it wrote itself and result files of its own batches, by exact name. Never a folder with anything else in it.
- No network connections. The app does not open Claude or a web page by itself.
- Logs hold batch ids, job types, counts and error codes. Never titles, texts or file names.
- Everything Claude made is marked `Draft from Claude. Check it before you use it.` until approved.

## Review Focus

1. **Claude saves while the app is looking**: half a file, a file written twice, a second version after the first was imported. No draft is lost or doubled, and nothing she edited or approved changes by itself. (N1, N2, F3)
2. **The answer fits the format and is still wrong**: minutes that do not add up, a rubric with two equal levels, an outline of 1 day for 2. She is told next to the draft, and can still fix and approve it. (B2, C1, C3)
3. **A hostile or damaged result**: a 3 GB file, a link to another file, a batch id with `..`, markup in a title, a job she never sent, control characters in text that goes into a PowerPoint file. (N1, N2, N3)
4. **The app was locked or closed when the answer came**, or she imports the same answer by hand as well: it is there once after unlocking. (F3)
5. **Something a request or draft belongs to is gone** before the answer comes: the unit, the file, the folder itself. The draft is still there and can be approved without it. (F3, B2, C3)

## How the work runs in parallel

### Order

```
now:                 N1 N2 N3 N4 N5 N6  (any order) ─────────────┐
Milestone 1 on main: F1 ──> F2 ──> F3 <──────────────────────────┘
                                    ├──> A1 A2 A3 ─────────────┐
                                    ├──> B1 B2 ────────────────┤
                                    └──> C1 C2 C3 ─────────────┤
Milestone 2 on main, and A1 to A3 joined: ──> F4 ──> A4  B3  ──┴──> J1 ──> J2
```

**What can be built before Milestone 2 is finished:** everything but F4, A4, B3 and the joining. Four kinds of draft need nothing about students or grading. The rubric needs Milestone 2's rubrics, and the ticks for misconceptions need its comment bank; both are in A4 and B3.

**What can be built before Milestone 1 is finished:** N1 to N6. N1 to N4 are new files only. N5 makes small edits to `package.json` and the workflow, which its thread asks Milestone 1's joining session about first. N6 changes instructions and the skill, so it is joined after Milestone 1 is on `main`.

Tasks inside a track run in order. Tracks do not wait for each other.

### Branches

- Until F4, the work lives on ordinary branches made from `main` (the N tasks: from `m1-day-one-tools` until it is merged, and joined only after that merge). The foundation's branch is the one the tracks start from and are joined into.
- The milestone branch is `m3-claude-handoff`. F4 creates it, **and only after Milestone 2 is on `main`**: the Windows test copy opens the highest-numbered `m<N>-` branch and would leave Milestone 2 early. No other branch may have a name of that form.

### Who owns which files

A track edits only its own row. Anything else goes to the joining session as a request.

| Owner | Files |
|---|---|
| Foundation, then the joining session | Everything the Milestone 1 and 2 tables give to their joining sessions, and: `src/shared/contract/{handoff,plans}.ts`, `src/main/handoff/**` except the N tasks' files, `src/main/features/handoff/{index,store,engine,approve}.ts`, `src/renderer/src/features/handoff/DraftViews.ts`, the mounting of `AskLinks` and `PlansPanel` in other features' screens, and the small hooks in `features/library`, `features/labs`, `features/grading` named in F2 and F4 |
| N1, N2 | `src/main/handoff/read-result.ts`, `src/main/features/handoff/folder.ts` |
| N3 | `src/main/handoff/slides/**`, `scripts/make-slide-base.py` |
| N4 | `src/main/features/plans/documents.ts`, `src/shared/plans/words.ts` |
| N5 | `scripts/build-skill.js`, `.github/workflows/ci.yml` |
| N6 | `skill/**`, the instructions in `src/main/handoff/{lab-draft,rubric-draft,lesson-outline,slide-deck,question-set}.ts`, `samples/**` |
| Track A | `src/main/features/handoff/{ask,topic-labels}.ts` once F3 is done, `src/renderer/src/features/handoff/ask/**`, `e2e/ask*.spec.ts` |
| Track B | `src/main/features/handoff/{drafts,approve-lab,approve-rubric}.ts` once F3 is done, `src/renderer/src/features/handoff/inbox/**`, `e2e/drafts*.spec.ts` |
| Track C | `src/main/features/plans/**` except `documents.ts` (with `approve.ts` for its three kinds), `src/renderer/src/features/plans/**`, `e2e/plans*.spec.ts` |

### Database migrations

F1 adds version 5, with every table of this milestone. Version 4 belongs to Milestone 2. The gap does no harm while Milestone 2 is not on `main`, because nobody's data meets version 5 before F4. Milestone 1 already has a table `draft`, for unfinished edits, so this one is `claude_draft`. Until F4 this version may be renumbered and edited. After F4 it is never edited.

### Joining, and the ledgers

As in the Milestone 1 plan. Ledgers: `.superpowers/sdd/2027-01-01-m3-claude-handoff/progress.md`, and `progress-a.md`, `-b`, `-c`.

## File Structure

```
src/shared/
  contract/handoff.ts, plans.ts      channels and types
  draft-formats.ts                   exists: shapes of the drafts
  plans/words.ts                     kinds of lesson segment in words
src/main/handoff/                    exists: formats, jobs, job-types. No Electron and no database in here.
  read-result.ts                     bytes -> checked answers
  slides/base.ts, build.ts           a deck as a PowerPoint file
src/main/features/handoff/
  store.ts                           tables: batches, jobs, drafts
  folder.ts                          the folder: write a batch, look for results, clear
  engine.ts                          send, import, clear
  ask.ts, topic-labels.ts            from a form to a job
  drafts.ts, approve*.ts             what she does with a draft
src/main/features/plans/             index.ts, outlines.ts, questions.ts, slides.ts, documents.ts
src/renderer/src/features/handoff/   ask/ (forms, outbox), inbox/ (drafts), DraftViews.ts
src/renderer/src/features/plans/     outlines, question sets and slides: drafts and saved ones
```

---

## First wave: no screen needed

### Task N1: Reading a result

**Files:** Create `src/main/handoff/read-result.ts`. Test: `read-result.test.ts`.

**Interfaces:**
- Consumes: `resultSchema`, `RESULT_MAX_BYTES`, `JOB_TYPES`, `HandoffJob`.
- Produces:

```ts
type Answer =
  | { jobId: string; state: 'done'; note: string; content: unknown }      // content has been through the job type's own schema
  | { jobId: string; state: 'failed'; reason: string }                    // Claude's words
  | { jobId: string; state: 'unusable' };                                 // it did not fit
type ReadResult =
  | { ok: true; batchId: string; answers: Answer[]; unanswered: string[] }
  | { ok: false; why: 'too-big' | 'not-json' | 'not-a-result' | 'newer' | 'unknown-batch' };
/** `jobsOf` gives the jobs of a batch this app sent, as the app kept them, or null. */
function readResult(bytes: Uint8Array, jobsOf: (batchId: string) => HandoffJob[] | null): ReadResult;
/** What she pasted from a chat: the text, or what is inside its one code block. */
function pastedResult(text: string): Uint8Array;
```

One answer that does not fit spoils only itself. A job the batch does not have is left out. A `__proto__` key never reaches a draft: zod refuses it in the envelope and drops it inside an output. A test shows both. `newer` is a right `format` with a higher `version`.

- [ ] **Step 1: Write the failing tests**

```ts
const jobs = (id: string) => (id === 'b' ? [labJob, rubricJob] : null);
it('keeps the good answer when the other does not fit', () => {
  const read = readResult(bytes({ ...good, jobs: [done(labJob, sampleLab()), done(rubricJob, { title: 'x' })] }), jobs);
  expect(read).toMatchObject({ ok: true, answers: [{ state: 'done' }, { jobId: rubricJob.id, state: 'unusable' }], unanswered: [] });
});
it('leaves out a job that was never sent, and names one that is not answered', () => {
  const read = readResult(bytes({ ...good, jobs: [done({ id: 'other' }, {})] }), jobs);
  expect(read).toMatchObject({ ok: true, answers: [], unanswered: [labJob.id, rubricJob.id] });
});
it.each([['[', 'not-json'], ['{}', 'not-a-result'], ['{"format":"teachers-helper/result","version":2}', 'newer']])('%s', (text, why) =>
  expect(readResult(bytes(text), jobs)).toEqual({ ok: false, why }));
it('reads what a chat gives: a code block with words around it', () =>
  expect(readResult(pastedResult('Here it is:\n```json\n' + JSON.stringify(good) + '\n```\nEnjoy!'), jobs)).toMatchObject({ ok: true }));
```

Also: all four samples in `src/main/handoff/samples/` read as `done`; a file with a byte order mark; `RESULT_MAX_BYTES` and one byte more; an unknown batch.

- [ ] **Step 2: Run to see them fail.** Run: `npx vitest run src/main/handoff/read-result.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use `JOB_TYPES[type].read(job, output).draft`. Its `lookAt` is worked out again each time a draft is shown, because she can edit it, so it is not returned here.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Read a result from Claude`.

### Task N2: The hand-off folder

**Files:** Create `src/main/features/handoff/folder.ts`. Test: `folder.test.ts`. Not in `src/main/handoff/`: a test there makes sure that the code which builds requests can reach no file and no database. Leave that test as strict as it is.

**Interfaces:**
- Consumes: `HandoffRequest`, `resultFileName`, `RESULT_MAX_BYTES`, `writeFileAtomic`.
- Produces:

```ts
interface BatchFile { name: string; from: string }        // goes to files/<name>. The names are final: see attachmentNames
function attachmentNames(wanted: string[]): string[];     // unique without regard to case, safe, 'files/<name>' within 255 characters and the name within 200 bytes, ending kept
class HandoffFolder {
  constructor(o: { dir(): string; onResult(batchId: string, bytes: Uint8Array): Promise<boolean>; onProblem(batchId: string, why: 'too-big' | 'unreadable'): void; settleMs?: number; pollMs?: number });
  send(request: HandoffRequest, files: BatchFile[]): Promise<void>;     // throws a PlainError, and then leaves nothing behind
  watch(batches: { id: string; waiting: boolean }[]): void;             // every batch whose jobs are still kept; replaces the list
  lookNow(): Promise<void>;
  clear(batchId: string, names: string[], read: string | null): Promise<'cleared' | 'away'>;   // the request first, then its result, and that only if its SHA-256 is `read`. 'away': the hand-off folder is not there now
  stop(): void;
}
```

`send` writes into `requests/.<batchId>.part` and renames it at the end, so that Claude never sees half a batch. Besides `request.json` and `files/` it writes `READ ME.txt`: what the folder is, what to type in Claude, and `Please do not put anything about students in here.` It makes `requests/` and `results/` if they are missing.

Only names of the form `result-<batchId>.json` for a batch in the list are looked at. Each is opened with `O_NOFOLLOW`, must be an ordinary file, and is measured before it is read. It is passed on when two looks 500 ms apart find the same size and time. The same bytes are passed on once, which is remembered only after `onResult` has answered true: a lock or an error in between means it is offered again. That memory ends with the app; the engine copes with an answer it has had before (F3). It uses `fs.watch` where that works and looks every 5 seconds while a batch has `waiting`, because a folder synced by another service does not always announce changes. iCloud leaves `.result-….json.icloud` for a file it has not fetched: that counts as not there yet.

`clear` deletes `request.json`, `READ ME.txt`, the files it copied and then the empty folders, and then the result. `.DS_Store`, which Finder leaves behind, goes too. A folder that holds anything else stays. A `.part` folder from a crash is removed at the next `send`.

- [ ] **Step 1: Write the failing tests**

```ts
it('shows a batch only when it is whole', async () => {
  const seen: string[][] = []; const spy = setInterval(() => seen.push(readdirSync(requests).filter((n) => !n.startsWith('.'))), 1);
  await folder.send(request, [{ name: 'sheet.docx', from: bigFile }]); clearInterval(spy);
  expect(readdirSync(join(requests, 'b')).sort()).toEqual(['READ ME.txt', 'files', 'request.json']);
});
it('leaves nothing behind when a file is gone', async () => { await expect(folder.send(request, [{ name: 'a', from: '/gone' }])).rejects.toThrow('could not be read'); expect(readdirSync(requests)).toEqual([]); });
it('waits for a file that is still being written', async () => { appendFileSync(result, half); await sleep(settle / 2); expect(got).toEqual([]); appendFileSync(result, rest); await until(() => got.length === 1); expect(got[0]).toEqual(whole); });
it('follows no link and reads no giant', async () => { symlinkSync('/etc/passwd', result); await folder.lookNow(); truncateSync(other, 3e9); await folder.lookNow(); expect(got).toEqual([]); expect(problems).toContainEqual(['c', 'too-big']); });
it('clears only what is its own', async () => { writeFileSync(join(requests, 'b', 'my notes.txt'), 'x'); await folder.clear('b', ['sheet.docx'], sha(result)); expect(readdirSync(join(requests, 'b'))).toEqual(['my notes.txt']); expect(existsSync(result)).toBe(false); });
```

The first test also asserts that no entry of `seen` names a batch without its `request.json`. Also: the same bytes saved again are passed on once; a second version is passed on; the folder itself missing and coming back; `attachmentNames` with an emoji, 255 bytes, a slash, and two equal names (the second becomes `name (2).docx`), each of which passes `requestSchema`; a result offered again after `onResult` said false; `clear` leaves a result with another SHA-256; a batch that is not in the list is not touched.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** Windows has no `O_NOFOLLOW`: use `lstat` there, for the test copy.
- [ ] **Step 4: Run to see them pass,** ten times in a row for this file, because it is about timing. Expected: all passed.
- [ ] **Step 5: Commit** with the message `The folder shared with Claude`.

### Task N3: Slides as a PowerPoint file

**Files:** Create `src/main/handoff/slides/base.ts`, `build.ts`. Test: `build.test.ts`. Use `scripts/make-slide-base.py`, which writes `base.ts`: the base file as base64 in an ordinary module.

**Interfaces:** Produces `function buildSlides(deck: SlideDeck): Uint8Array`.

**Already tried, on 2027-01-01:** a prototype filled the base file with the sample deck. python-pptx and LibreOffice opened it, and PowerPoint on Windows opened it without offering a repair. Keynote has not been tried.

Chosen over `pptxgenjs` 4.0.1, which also worked but holds network code, depends on a package with known faults (`image-size`), and does not make titles that other programs recognise.

- Layouts: title slide for `title`, title and content for a slide with bullets, title only for the rest. Titles and bullets use the layout's own places, so that her design changes in PowerPoint reach them.
- Text shrinks to fit. Programs apply that only when a text is edited, so `build.ts` also sets the size itself: bullets at 28, 24 or 20 points by the number of lines they will need, never under 18. Table text 20 points, 16 with more than 5 rows.
- `answer` goes to the notes as `Answer: …`, before `notes`. `pictureIdea` comes last in the notes as `Picture idea: …`. Neither is ever on the slide.
- An empty table cell stays empty. Columns share the width.
- Text is escaped, and characters that XML does not allow are taken out.
- The file names no author. The base's thumbnail and printer settings are taken out of the base.

- [ ] **Step 1: Write the failing tests**

```ts
const open = (deck: SlideDeck) => { const z = unzipSync(buildSlides(deck)); return (path: string) => strFromU8(z[path]); };
it('puts answers and picture ideas in the notes and nowhere else', () => {
  const read = open(deckOf({ kind: 'question', title: 'Why?', answer: 'SECRET', pictureIdea: 'A SALAD' }));
  expect(read('ppt/slides/slide1.xml')).not.toMatch(/SECRET|A SALAD/);
  expect(read('ppt/notesSlides/notesSlide1.xml')).toMatch(/Answer: SECRET[\s\S]*Picture idea: A SALAD/);
});
it('survives what people and Claude type', () => { const read = open(deckOf({ title: 'a < b & "c" \u0001 🧪' })); expect(read('ppt/slides/slide1.xml')).toContain('a &lt; b &amp; "c"  🧪'); });
```

Also: every part named in a relationship exists, and every part has a content type; the largest deck the schema allows (40 slides, 6 bullets of 200 characters and a table of 5 by 7); the sample deck has 12 slides and 12 notes. A script run by hand here, not in the suite, opens the sample and the largest deck with python-pptx and turns them into pictures with LibreOffice: look at each. Nothing may run off a slide that keeps to the instructions: 5 bullets of 15 words, or 2 bullets and a table of 5 by 7 with a few words in each cell. Beyond that the text may run off the bottom, since `lookAtSlides` already says `a lot of text for a slide`, but the file must still open.

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** The base is a module, so it needs no file at run time and the packaged app needs nothing special.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Slide files from a deck`. Put the sample file where the project owner can get it and ask them to open it in PowerPoint if the trial file was not opened yet.

### Task N4: Outlines and questions on paper and as Markdown

**Files:** Create `src/main/features/plans/documents.ts`, `src/shared/plans/words.ts`. Test: `documents.test.ts`.

**Interfaces:**
- Consumes: `html`, `PrintDoc`, `LessonOutline`, `QuestionSet`.
- Produces:

```ts
const SEGMENT_WORDS: Record<(typeof SEGMENT_KINDS)[number], string>;            // 'check-in' -> 'Check-in'
function startTimes(segments: { minutes: number }[]): number[];                 // minutes from the start of class: [0, 5, 17]
function outlineDoc(o: LessonOutline): PrintDoc;
function questionsDoc(q: QuestionSet, o: { answers: boolean }): PrintDoc;        // without answers it can go to students
function outlineMarkdown(o: LessonOutline): string;
function questionsMarkdown(q: QuestionSet): string;
```

Each day of an outline starts on a new page and takes about two: one column, a heading for each segment with its start, minutes and kind, then what the teacher does, what students do, what is needed, and the check-in questions with answers. First comes `To prepare`: everything in `uses`, each once. Choices get letters. Markdown escapes what would be read as markup, as the lab export does.

- [ ] **Step 1: Write the failing tests:** start times; `To prepare` names a thing once though three segments use it; the copy without answers holds no `answer`, `explanation` or `listenFor` text; a title with `#` and `*` comes out as typed. The PDF itself is read back in C1 and C2, which have the channels for it.
- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit** with the message `Outlines and questions on paper`.

### Task N5: The skill with every release

**Files:** Create `scripts/build-skill.js`. Modify `package.json` (script `skill`), `scripts/build-trial-kit.js` (use it), `.github/workflows/ci.yml`, `docs/handoff.md` ("Publishing a build" expects three files), `docs/install.md` (a part `Adding the Claude skill`, taken from `trial-kit/start-here.html`, which worked). Test: `src/main/handoff/skill.test.ts`.

`npm run skill` makes `dist/claude-skill.zip`, which holds `teachers-helper-skill.zip`, the one Claude gets: Safari unpacks a download by itself, and so the inner one stays whole. The release job attaches `claude-skill.zip`. The script uses `fflate`, so that it runs on every machine. The install page says that a teacher who added the skill from the trial kit need not do it again, unless N6 changed it. It also names the privacy setting above, for plans that have it.

- [ ] **Step 1: Write the failing test:** the zip holds `teachers-helper/SKILL.md` and `teachers-helper/scripts/check_result.py` and nothing else, and `python3` runs the checker out of it on a sample.
- [ ] **Step 2: Run to see it fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** The workflow passes the zip between jobs as an artifact, like the DMGs.
- [ ] **Step 4: Run to see it pass.** The release job itself can only be seen at the next release: say so in the ledger.
- [ ] **Step 5: Commit** with the message `The skill as part of each release`.

### Task N6: Less waiting, same quality

**Files:** Modify the instructions and `skill/teachers-helper/SKILL.md` only where a trial shows a gain. Create `docs/handoff-timing.md`.

A lab took about 10 minutes in the teacher's account. In the cloud, the sample outline took 2 minutes and the sample rubric 1. Most of the lab's time is likely its length: about 40 steps and notes at three inquiry levels, and then the whole file is often written a second time to copy or correct it. That is a guess, so measure first.

- [ ] **Step 1: Measure** the trial request and the four samples as they are, three runs each, with a fresh agent that has only the skill and the folder. Note the time, the output tokens, the number of checker runs and how often the whole result was written.
- [ ] **Step 2: Try one change at a time,** three runs each: fix a flagged problem with a small edit instead of writing the file again; copy the checked file to `results/` instead of writing it twice; shared safety steps of the two open levels written once in the lab's instructions as short as possible; tighter length guides for `teacherNotes`, notes on materials and model answers.
- [ ] **Step 3: Compare blind.** A fresh reviewer gets the labs without knowing which is which and judges safety, completeness, whether amounts add up, and whether a teacher could run it. A change that is faster and loses anything in safety or completeness is not kept. A change that leaves something out which she may want is a tradeoff for the project owner: describe it and wait.
- [ ] **Step 4: Keep what held,** refresh the snapshots and samples, and write the numbers into `docs/handoff-timing.md`. A changed skill must still answer requests from the trial kit. Say in the ledger whether she has to add the skill again; prefer changes in the instructions, which reach her with the app.
- [ ] **Step 5: Commit** with the message `Faster drafts`.

---

## Foundation

### Task F1: Tables, types and places

**Files:** Create `src/shared/contract/handoff.ts`, `plans.ts`, `src/main/features/handoff/{index,store}.ts`, `src/main/features/plans/index.ts`, the renderer components below as stubs, `DraftViews.ts`, one `style.css` for each of the two features. Modify `migrations.ts`, `ipc-contract.ts`, `index.ts`, `context.ts`, `App.tsx`, `routes.ts`, `Sidebar.tsx`, `Today.tsx` and its contract (`drafts: number`), the export tests that list every table. Test: `store.test.ts`, `migrations.test.ts`, `e2e/claude-shell.spec.ts`.

```sql
CREATE TABLE handoff_batch(id TEXT PRIMARY KEY, sent_at TEXT NOT NULL, written_at TEXT, read_sha TEXT, cleared_at TEXT);
CREATE TABLE handoff_job(id TEXT PRIMARY KEY, batch_id TEXT REFERENCES handoff_batch(id) ON DELETE SET NULL, type TEXT NOT NULL, title TEXT NOT NULL,
  unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL, ask TEXT NOT NULL, job TEXT NOT NULL, files TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL CHECK(state IN ('outbox','sent','answered','failed','closed')), reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE claude_draft(id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES handoff_job(id), type TEXT NOT NULL, unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL,
  title TEXT NOT NULL, received TEXT NOT NULL, content TEXT NOT NULL, note TEXT NOT NULL, left_out TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL CHECK(state IN ('waiting','approved','discarded','replaced')), received_at TEXT NOT NULL, decided_at TEXT, became_id TEXT);
CREATE TABLE lesson_outline(id TEXT PRIMARY KEY, unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL, title TEXT NOT NULL, class_minutes INTEGER, content TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE question_set(id TEXT PRIMARY KEY, unit_id TEXT REFERENCES unit(id) ON DELETE SET NULL, title TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
```

`ask` is the form as she filled it in, for `Ask again`. `job` is the `HandoffJob`, which is what a result is read against. `received` is what came, `content` what it is after her edits; they are equal until she edits. `left_out` holds the places of questions she has unticked (C2). `files` holds the final name and the material of each attachment. A job is `closed` when it failed and she asked again or removed it. `written_at` is set when the batch is in the folder, `read_sha` when a result has been taken in. `became_id` is the lab, rubric, outline or question set, or the path of the slide file inside the library.

```ts
// contract/handoff.ts. Every channel needs the vault unlocked.
type Ask =                                                    // what a form sends; the main process turns it into the job's input
  | { type: 'lab-draft'; unitId: string | null; input: LabDraftInput }
  | { type: 'lesson-outline'; unitId: string | null; input: Omit<LessonOutlineInput, 'materials'>; materialIds: string[] }
  | { type: 'question-set'; unitId: string | null; input: QuestionSetInput }
  | { type: 'slide-deck'; unitId: string | null; outlineId: string; day: number | null; maxSlides: number | null; notes: string }
  | { type: 'rubric-draft'; unitId: string | null; input: RubricDraftInput; materialId: string | null; sendFile: boolean };
interface JobInfo { id: string; type: JobTypeName; title: string; unitName: string | null; createdAt: string; sentAt: string | null; state: 'outbox' | 'sent' | 'failed'; reason: string }
interface BatchInfo { id: string; sentAt: string; jobs: JobInfo[]; partlyAnswered: boolean }
interface HandoffView { outbox: JobInfo[]; sent: BatchInfo[]; failed: JobInfo[]; folderOk: boolean; problem: string | null }
interface DraftInfo { id: string; type: JobTypeName; title: string; unitName: string | null; receivedAt: string; state: 'waiting' | 'approved' | 'discarded' }
interface Draft extends DraftInfo { unitId: string | null; content: unknown; input: unknown; leftOut: string[]; note: string; lookAt: string[]; edited: boolean; becameId: string | null }
'handoff:get': [void, HandoffView];
'handoff:ask': [{ jobId: string | null; ask: Ask }, { jobId: string }];   // with a jobId it changes one that is still in the outbox
'handoff:getAsk': [{ jobId: string }, { ask: Ask; files: { materialId: string; name: string; complete: boolean }[] }];  'handoff:askAgain': [{ jobId: string }, { jobId: string }];  'handoff:removeJob': [{ jobId: string }, void];
'handoff:preview': [{ jobIds: string[] }, { jobId: string; title: string; told: { label: string; text: string }[]; files: string[]; instructions: string }[]];  'handoff:openFile': [{ jobId: string; name: string }, void];
'handoff:topicLabels': [void, string[]];
'handoff:send': [{ jobIds: string[] }, void];  'handoff:showFolder': [void, void];  'handoff:showRequest': [{ batchId: string }, void];
'handoff:importFile': [void, ImportAnswer];  'handoff:importText': [{ text: string }, ImportAnswer];   // importFile opens a file window itself
type ImportAnswer = { added: number; message: string | null };
'drafts:list': [void, DraftInfo[]];  'drafts:get': [{ id: string }, Draft];  'drafts:save': [{ id: string; content: unknown; leftOut: string[] }, { lookAt: string[] }];  'drafts:setUnit': [{ id: string; unitId: string | null }, void];
'drafts:approve': [{ id: string }, { becameId: string }];  'drafts:discard': [{ id: string }, void];  'drafts:bringBack': [{ id: string }, void];
// contract/plans.ts
interface PlanInfo { id: string; unitId: string | null; title: string; updatedAt: string }
'outlines:list': [void, PlanInfo[]];  'outlines:get': [{ id: string }, PlanInfo & { content: LessonOutline; unfinished: unknown; missing: string | null; classMinutes: number | null }];  'outlines:save': [{ id: string; unitId: string | null; content: unknown }, { missing: string | null }];  'outlines:delete': [{ id: string }, void];
'outlines:print': [{ id: string; to: 'printer' | 'file' }, { savedAs: string | null }];
'questions:list' | 'questions:get' | 'questions:save' | 'questions:delete': the same with QuestionSet and without classMinutes;  'questions:print': [{ id: string; answers: boolean; to: 'printer' | 'file' }, { savedAs: string | null }];
```

Changed on 2027-01-01 for Track C. `input` is what was sent with the job, read from its row. An edit of a saved outline or question set that does not fit its schema is kept in the table `draft` as `unfinished`, and `missing` says what it needs. `content` stays the last whole version, which printing, slides and the export use.

| Route or slot | Component | Track |
|---|---|---|
| `/claude-drafts/*` | `features/handoff/inbox/Inbox`, with `ask/Outbox` above the list | B, A |
| `/claude-drafts/ask/:type?unit=…&outline=…` | `features/handoff/ask/AskScreen` | A |
| `/claude-drafts/:id` | `features/handoff/inbox/DraftPage` | B |
| `AskLinks({ unitId })` on a unit page, the lab list, and Rubrics | `features/handoff/ask/AskLinks` | A |
| `DraftViews: Record<JobTypeName, { View: ComponentType<{ content; leftOut; input; unitId; becameId; onChange: ((next: { content; leftOut }) => void) \| null }>; approveLabel: string; needsUnit: boolean }>` | lab and rubric; the other three | B; C |
| `/teaching/outlines/:id`, `/teaching/questions/:id`, and `PlansPanel({ unitId })` on a unit page and, with null, under the units | `features/plans/…` | C |

This task also puts `AskLinks` and `PlansPanel` in their places on the unit page and the lab list (Rubrics follows in F4), and takes over Milestone 2's hook for saving while she types, `useAutoSave` in `src/renderer/src/hooks/`.

The sidebar shows the number of waiting drafts beside `Claude drafts`, and Today one line, `2 drafts from Claude are waiting`, that leads there.

- [ ] **Step 1: Write the failing tests.** The store: a job goes from outbox to sent to answered; deleting a unit keeps its jobs, drafts, outlines and question sets; a batch id and job id made by the store pass `requestSchema`. End to end: each route opens its stub, and Today and the sidebar show a draft put in by the store.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass with `npm run typecheck`.
- [ ] **Step 5: Commit** with the message `Tables, channels and screens for the Claude hand-off`.

### Task F2: What the hand-off needs from the library and the lab kit

**Files:** Modify `features/library/{index,index-client,index-worker}.ts` and where files are added, `features/labs/labs.ts`, `context.ts`, `index.ts`. Test: beside each.

```ts
interface TeachingFiles {                                                          // registerLibrary returns it
  textOf(materialId: string, max: number): Promise<{ text: string; complete: boolean } | null>;   // null: no text can be read from it
  pathOf(materialId: string): Promise<{ path: string; name: string; bytes: number }>;             // PlainError if it is gone
  addFile(unitId: string, name: string, bytes: Uint8Array): Promise<{ path: string }>;            // never replaces: 'name (2).pptx'
}
function addClaudeLab(db: Db, content: LabContent, unitId: string | null, now: Date): string;      // source 'claude', not verified, no safety step done
```

`textOf` gives the text as it was written, not as the search index folds it. If the index keeps only the folded text, the worker reads the file again for this. It cuts at a paragraph, or else at a word, within `max` characters.

- [ ] **Step 1: Write the failing tests:** text with accents and line breaks comes back as written; a 50,000-character file with `max` 20,000 gives `complete: false` and no more than 20,000; a locked PDF gives null; `addFile` twice gives two files, and a disk that is full leaves no half file; a lab added by `addClaudeLab` cannot print its handout or prep sheet through `labs:print`, and its text cannot change that.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Files and labs for the Claude hand-off`.

### Task F3: Send, import, clear

**Files:** Create `features/handoff/engine.ts`, `approve.ts`, `approve-lab.ts`, `ask.ts` with the lab only, `drafts.ts`, and a bare `inbox/DraftPage.tsx` that shows a draft, its note, `Approve` and `Discard`. Modify `features/handoff/index.ts`. Test: `engine.test.ts`, `drafts.test.ts`, `e2e/handoff-loop.spec.ts`.

After this task the whole loop works for a lab, plain as it looks. That is what lets the tracks start together: each then adds to files that are its own.

**Interfaces:** Consumes N1, N2, `store.ts`. Produces:

```ts
class HandoffEngine { constructor(o: { ctx: FeatureContext; files: TeachingFiles; folder: HandoffFolder });
  send(jobIds: string[]): Promise<void>; take(bytes: Uint8Array): ImportAnswer; }
// approve.ts only collects what each kind's owner exports: approve-lab, approve-rubric (B), features/plans/approve (C; stubs that refuse until then)
interface Approver { prepare?(o: { content: unknown; unitId: string | null }): Promise<unknown>;            // writes a file, outside the transaction
  approve(o: { db: Db; content: unknown; input: unknown; leftOut: string[]; unitId: string | null; prepared: unknown; now: Date }): string }   // gives becameId, inside one transaction
const APPROVERS: Record<JobTypeName, Approver>;
function approveDraft(id: string): Promise<{ becameId: string }>;   // one at a time for each draft; looks at the state again before prepare and before approve
```

Rules:

- **Send.** At most 50 jobs in a batch. The batch id is `<date>-<8 random letters and digits>`, such as `2027-01-06-k3f9x2ab`. Names of attachments are settled with `attachmentNames` before the request is built, so that the job and the folder agree. Then: the rows are written as sent; `vault.flush()` puts them on disk; the folder is written; `written_at` is set. If the folder cannot be written, the jobs go back to the outbox with the reason in words.
- **After a crash in between** there is a batch with `written_at` null. At the next unlock, and only if the hand-off folder can be reached: if `requests/<id>` is there, `written_at` is set; if not, its jobs go back to the outbox. A batch that was written never goes back by itself, however long its folder cannot be found: she may have moved it or unplugged a drive.
- **Import** happens only while unlocked. The engine looks at every unlock, when the window gets the focus, and while it waits. It watches every batch whose jobs are kept, answered and cleared ones too.
- **An answer she has had already** is left alone: for each job, if what came equals `received` of any draft of that job, in any state, nothing happens. Compare the parsed content, not the bytes. This is what holds when Claude redoes one job and writes the others again as they were, when the same answer comes by folder and by hand, and after a restart.
- **A new answer** for a job is always a new draft with a new id. If the draft before it is waiting and not edited, that one becomes `replaced` and is no longer listed. Otherwise it stays as it is. Saving or approving a replaced draft is refused with `Claude has sent a newer version of this draft.` and a link to it, so that she never approves something other than what she was reading.
- **Failed and unusable** answers put the job under `Claude could not do these` with Claude's reason, or `Claude's answer did not fit. Ask again.` A batch with answers missing says so and stays open.
- **Clear.** A batch is finished when each of its jobs is answered with no draft waiting, or closed. She can also give up on jobs that are still waiting, which closes them. Before clearing, the engine looks at the folder once more and then calls `vault.flush()`. The result is deleted only if it is the one in `read_sha`. When the hand-off folder is away, clearing is tried again at each unlock, as it is when `clear` throws. A result that comes for a cleared batch is still read, by hand or by folder.
- Batches, jobs and decided drafts are deleted 60 days after the last of their batch was decided. What approved drafts became stays.

- [ ] **Step 1: Write the failing tests**

```ts
it('takes the same answer once, by folder and by hand', async () => { await send([lab]); put(result); await until(() => drafts().length === 1); expect(engine.take(result)).toEqual({ added: 0, message: 'You have this answer already.' }); expect(drafts()).toHaveLength(1); });
it('replaces a draft she has not touched, and only that', async () => { engine.take(v1); const first = waiting()[0]; engine.take(v2); expect(waiting()).toMatchObject([{ title: 'Second' }]);
  await expect(approveDraft(first.id)).rejects.toThrow('newer version'); edit(waiting()[0], 'Mine'); engine.take(v3); expect(waiting().map((d) => d.title).sort()).toEqual(['Mine', 'Third']); });
it('leaves the others alone when one of three is redone', async () => { engine.take(three); edit(draftOf(a), 'Mine'); await approveDraft(draftOf(b).id); discard(draftOf(c)); engine.take(threeWithNew(c)); expect(waiting().map((d) => d.title).sort()).toEqual(['C again', 'Mine']); });
it('knows an answer again after a restart', async () => { engine.take(v1); discard(waiting()[0]); await restart(); await folder.lookNow(); expect(waiting()).toEqual([]); });
it('goes back to the outbox when the folder cannot be written', async () => { writeFileSync(join(dir, 'requests'), 'a file in the way'); await expect(engine.send([id])).rejects.toBeInstanceOf(PlainError); expect(view().outbox).toHaveLength(1); });
it('does not take a folder that is away for a batch that was never sent', async () => { await engine.send([id]); renameSync(dir, away); await unlockAgain(); expect(view().outbox).toEqual([]); renameSync(away, dir); putResult(); await until(() => waiting().length === 1); });
it('approves once, however often she presses', async () => { const all = await Promise.allSettled([approveDraft(d), approveDraft(d)]); expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(1); expect(labs()).toHaveLength(1); });
it('keeps the draft when its unit is gone', () => { db.run('DELETE FROM unit'); engine.take(v1); expect(drafts()).toMatchObject([{ unitId: null }]); });
```

`e2e/handoff-loop.spec.ts`: ask through the channel, send, lock the app, have the test write `result-<id>.json` as Claude would after running the real `check_result.py` on it, unlock, find one draft, and approve it into the lab kit. Then the same with the folder moved away and back.

- [ ] **Step 2 to 4:** see them fail, implement, see them pass. Run the end-to-end file ten times in a row.
- [ ] **Step 5: Commit** with the message `Requests out, answers in`.

### Task F4: Open the milestone branch (after Milestone 2 is on `main` and A1 to A3 are joined)

- [ ] Merge `origin/main`, and check that version 5 follows Milestone 2's last version; renumber it if not. Read this plan against what Milestones 1 and 2 changed while being joined, and correct it in the same commit.
- [ ] Put `AskLinks` on Rubrics. Add `addClaudeRubric(db, content: RubricDraft, now): string` in `features/grading/rubrics.ts`: sorts levels from most to fewest points, drops `basis`, and refuses two levels with equal points with `Two levels of “…” are worth the same points. Change one first.`
- [ ] **The no-student-data test,** `src/main/features/handoff/no-student-data.test.ts`. Load the practice class, add a unit, files and comments, and ask for every job type with everything ticked; until A4 is there, the rubric job is made with `rubricDraftJob` directly. Look at all bytes that `send` writes: no full name, no code, and no preferred name as a whole word, apart from words that are in the fixed instructions themselves. A second test takes from the schema every table with a foreign key that leads to `student`, except `task`, and fails if `features/handoff/**` or `features/plans/**` has one of them after `FROM`, `JOIN`, `INTO`, `UPDATE` or `DELETE FROM`, or imports anything from the features people, capture, grading, samples or conference. The one import allowed is `addClaudeRubric` in `approve-rubric.ts`. `topic-labels.ts` may read `topic`, `kind` and `unit` of `comment`.
- [ ] Run the whole suite and the packaged app. Push `m3-claude-handoff` and `mac-test/m3`, and expect both runs green. Tell A4 and B3 to start.

### What the foundation leaves for the tracks

F1 to F3 were built and reviewed on 2027-01-01, on `claude/project-thread-s839ru`. Each track makes its own branch from it (a name without `m3-`), and merges it in again before it reports. Where this part and the tasks differ, this part is right.

- **Names.** The table of drafts is `claude_draft`. The migration is version 5 and is changed only by the joining session.
- **All.** `ask.ts` and `drafts.ts` register their own channels, and `index.ts` stays as it is. Screens that read `handoff:get` ask again when the table `handoff` changes, too. Names in tests: `HandoffEngine` takes `folderAt(dir)`, and a stub of the settings needs `onChange`.
- **Saving while she types:** `useAutoSave` in `src/renderer/src/hooks/`, taken over unchanged from Milestone 2. It holds one text. For a whole draft, give it the content as JSON, with the draft's id as `target`, or use `autoSaver` from `auto-save.ts`. Do not change either file; ask for what is missing.
- **A:** each kind is a function in `BUILDERS` in `ask.ts`. `textOf` and `pathOf` throw a sentence she can read when a file is in iCloud, gone, a link, or could not be read. Null from `textOf` means that it has no readable text. `AskLinks` on the lab list has no unit; if it needs to know where it is, add a property and ask for the mounting.
- **B:** `engine.onArrival` is there for the notification. A draft that was replaced can be read and carries `newerId`. An approver's `missing(content)` names what is missing in an unfit draft; `content` can hold anything.
- **C:** the three approvers go into `src/main/features/plans/approve.ts`. `takeBack(prepared)` is called when a file was written and the approval then did not happen. It deletes exactly the path that `addFile` gave, and cannot use the vault, which may be locked. If `prepare` fails it cleans up after itself. `outlineDoc`, `questionsDoc` and the Markdown versions are in `documents.ts`, and `buildSlides` in `src/main/handoff/slides/build.ts`.

---

## Track A: Asking

All forms say under the title: `Claude sees what you type here. Do not put in anything about a student.` Fields keep what she typed when she leaves and comes back, until she adds the request. Every limit in an input schema shows as words beside its field.

### Task A1: Ask for a lab, see what goes, send

**Files:** Modify `ask.ts`. Create `AskScreen.tsx`, `AskLinks.tsx`, `LabForm.tsx`, `Outbox.tsx`, `SendPanel.tsx`. Test: `ask.test.ts`, `e2e/ask.spec.ts`.

`AskLinks` offers the kinds that make sense where it is. The lab form starts with the unit's name, 50 minutes, 1 period, 8 groups of 4, and the equipment she has marked as hers in the lab finder, each with a tick. `Add to the outbox` leads to `Claude drafts`.

The outbox lists what is not sent yet, each with `See what Claude gets`, `Change` and `Remove`. `See what Claude gets` shows the filled-in fields in words, the text of materials in full, and the names of attached files, each with `Open`; the fixed instructions are behind `Show the instructions too`. `Send to Claude…` opens the same page for everything in the outbox, with the button `Send` at its end. Then come three steps that stay until the answer is there:

1. `Open the Claude app and start a Cowork task with your hand-off folder.` with `Show the folder`
2. `Type: Do my Teacher's Helper requests.` with `Copy`
3. `Leave the Claude app open and your Mac awake. A lab takes about 10 minutes, and other drafts take less. You can do something else: the draft shows up here by itself.`

The times come from one list in the code, which N6's numbers correct. With several jobs the panel adds them up: `These 3 will take about 15 minutes.` Under it, closed: `Without the shared folder`, which says to attach `request.json` (with `Show the file`) to a normal chat and bring the answer back with `Bring in an answer`.

- [ ] **Step 1: Write the failing tests.** `buildJob(ask)` gives a job that passes `requestSchema` and holds what was typed; input beyond a limit is refused in the main process. End to end: ask for an enzyme lab from a unit by keyboard alone; see the typed idea in the preview; send; find the file in the folder; the three steps are there, and `Copy` puts the sentence on the clipboard.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Ask Claude for a lab`.

### Task A2: Ask for an outline

**Files:** Create `OutlineForm.tsx`, `MaterialPicker.tsx`. Modify `ask.ts`. Test: `ask.test.ts`, `e2e/ask-outline.spec.ts`.

The picker lists the unit's files with none ticked. The main process reads each ticked one with `textOf`, at most 20,000 characters each and 100,000 together; what is cut goes as `complete: false`, and the form says `Only the beginning of this file goes to Claude.` A file without readable text cannot be ticked and says why. The picker says: `Tick teaching materials only, never student work.` The place for misconception topics is left for A4.

- [ ] **Step 1: Write the failing tests:** two files and one that is too long come out in the job as they should; a file deleted between ticking and adding gives a sentence that names it; six files of 20,000 characters are held to the total.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Ask Claude for a lesson outline`.

### Task A3: Ask for questions and for slides

**Files:** Create `QuestionsForm.tsx`, `SlidesForm.tsx`. Modify `ask.ts`. Test: `ask.test.ts`, `e2e/ask-more.spec.ts`.

Questions: unit or topic, 3 hooks and 8 check-ins to start with. Slides: only from an approved outline, chosen in the form or given by the outline's page; which day, or all; the most slides, empty at first. With no outline yet the form says so and offers to ask for one. The outline is read from the database when the request is added, so a later edit does not change a request in the outbox; the preview shows the one that goes.

- [ ] **Step 1: Write the failing tests:** neither unit nor topic is refused; day 3 of a two-day outline is refused; the outline in the job is the saved one.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Ask Claude for questions and slides`.

### Task A4: Ask for a rubric, and tick misconceptions (after F4)

**Files:** Create `RubricForm.tsx`, `topic-labels.ts`. Modify `OutlineForm.tsx`, `ask.ts`. Test: `topic-labels.test.ts`, `ask.test.ts`, `e2e/ask-rubric.spec.ts`.

Rubric: pasted directions, or a file from the library. A file with readable text goes as text in `directions`, so that a normal chat needs one file only. One without, such as a scan, goes along as an attachment of at most 20 MB, and so does one with more than 50,000 characters, because a rubric made from half the directions would be wrong. A box `Send the file itself too` is there for directions with a table or picture. Levels 4; total points empty.

`topicLabels(db): string[]` is `SELECT DISTINCT topic FROM comment WHERE kind = 'misconception'`, sorted, and nothing more. Those of this unit come first in the form, by the `unit` word of the comment, which a second small query gives as labels too.

No topic is ticked for her. Above the list: `Only these words go to Claude. Do not tick a topic that names a student.` The bank refuses a new topic with a student's name in it, but cannot tell a name in small letters from a word, and the request builder may not read the student tables to check again. The page of what Claude gets shows the topics word for word.

- [ ] **Step 1: Write the failing tests:** a Word file goes as text and a scan as a file; a scan of 21 MB is refused with a sentence; the labels are texts and nothing else, each once; an entry she deletes from the bank is no longer offered. Extend F4's test with these two.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Ask Claude for a rubric`.

---

## Track B: Inbox, labs and rubrics

### Task B1: The inbox

**Files:** Modify `drafts.ts`, `DraftPage.tsx`. Create `Inbox.tsx`, `BringIn.tsx`. Test: `drafts.test.ts`, `e2e/drafts.spec.ts`.

When an answer arrives while the window is not in front, the app sends one notification, `A draft from Claude is ready.`, without a title. Locked, it sends none, because it does not read the answer until she unlocks. `Claude drafts` has, from the top: the outbox (Track A's slot), `Waiting for Claude` with how long ago each was sent and how long that kind takes; after three times as long it adds `Still nothing? Look in the Claude app: it may have a question for you.`, `Claude could not do these` with the reason, `Ask again` and `Remove`, and `Waiting for you`. Older ones are behind `Approved and discarded`; a discarded one can be brought back.

A draft's page shows the title, `Draft from Claude. Check it before you use it.`, the unit with a way to change it, `Claude's note`, `Look at these first` with the `lookAt` sentences if there are any, the draft itself through `DraftViews`, and `Approve`, `Discard`. Edits save 800 ms after typing stops, when a field is left, and before `Approve`, `Discard` or leaving the page go ahead. If a newer version arrives while the page is open, a line says so and the page stays as it is. The `lookAt` sentences follow the edits. An edit may leave a draft unfit for its schema, such as an emptied title: it is kept, and `Approve` says what is missing.

`Bring in an answer` takes a file through a window, a file dropped on the page, or pasted text. Each refusal is a sentence: too big, not an answer from Claude, an answer to a request this app did not send, made for a newer version.

- [ ] **Step 1: Write the failing tests.** `drafts:save` keeps an unfit draft and `drafts:approve` refuses it, in the main process; approving twice, also at the same moment, gives one result; a discarded draft cannot be approved until it is brought back. End to end: type a word and press `Approve` at once, and find the word in the lab. With the sample lab: it is counted on Today; the note and the draft are text even where they hold `<b>` and a link; lock while typing and find every word again; each refusal of `Bring in an answer`; one notification for a batch of three, none while the window is in front, and no title in it.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Drafts from Claude`.

### Task B2: Lab drafts

**Files:** Create `LabDraft.tsx`. Modify `approve-lab.ts`. Test: `drafts.test.ts`, `e2e/drafts-lab.spec.ts`.

The draft is shown as the lab kit shows a lab, all three inquiry levels included, and read only. `Add to the lab kit` approves it; `Add and edit` also opens it in the lab editor, which has everything needed to change it. The page says: `It arrives unverified. Its handout will not print until you have read it and done the safety check.` The link afterwards leads to the lab.

- [ ] **Step 1: Write the failing test,** the milestone's own sentence: ask for a lab on enzymes, answer as Claude would with a lab the size the trial gave (write one in the test's fixtures; the teacher's own result file is not in the repository), approve it, find it in the finder, be refused the handout, do the safety check and `I have read this lab`, and print it.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Lab drafts into the lab kit`.

### Task B3: Rubric drafts (after F4)

**Files:** Create `RubricDraftView.tsx`, `approve-rubric.ts`. Test: `drafts.test.ts`, `e2e/drafts-rubric.spec.ts`.

Each criterion shows its levels and, in quieter type, `From your directions: “…”` or `Added by Claude`. The total is on top. Levels, points, weights and wording can be changed here with the rubric editor of Milestone 2, if it can be used without a saved rubric; otherwise `Add and edit` as for labs. Approving gives a rubric template of her own, not marked as a draft.

- [ ] **Step 1: Write the failing tests:** the sample arrives with the same percent for the same levels as worked out by hand; equal points are refused with the sentence; levels in the wrong order come out sorted. End to end: approve the sample and use it for an assignment on a practice class.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Rubric drafts into grading`.

---

## Track C: Outlines, questions and slides

One component for each kind shows and edits both the draft and the saved thing, so what she learns in one place holds in the other.

### Task C1: Outlines

**Files:** Create `features/plans/outlines.ts`, `features/plans/approve.ts`, `OutlineEditor.tsx`, `OutlinePage.tsx`, `PlansPanel.tsx`. Modify `features/plans/index.ts`. Test: `outlines.test.ts`, `e2e/plans-outline.spec.ts`.

Shown by day, each segment with its start, minutes, kind, what teacher and students do, what is needed and its check-in questions. Every text can be changed in place; segments can be added, removed and moved with buttons and by keyboard. Each day shows `50 of 50 minutes`, or how many over or under. A saved outline has `Print`, `Save as PDF`, `Ask Claude for slides` and `Delete`. `PlansPanel` on the unit page lists the unit's outlines and question sets; those without a unit are listed under `Teaching`.

- [ ] **Step 1: Write the failing tests:** approving the sample gives an outline in its unit; moving a segment moves its questions and changes the start times; an outline of a deleted unit is still found. End to end: approve, change a segment to 10 minutes, see the day say `5 over`, print, and read the PDF back.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Lesson outlines`.

### Task C2: Hooks and check-ins

**Files:** Create `questions.ts`, `QuestionsEditor.tsx`, `QuestionsPage.tsx`. Test: `questions.test.ts`, `e2e/plans-questions.spec.ts`.

Each question of a draft has `Keep`, ticked at first. Unticking puts its place, such as `hooks.2`, into `leftOut`, and nothing is lost until she approves: then the set is saved without those. Removing or moving a question changes the places with it. Choices show letters, with the right one marked. Changing the right choice's text changes the answer with it. Printing offers `With answers` and `For students`.

- [ ] **Step 1: Write the failing tests:** only kept ones are saved, and an unticked one is still there after a lock and can be ticked again; the PDF read back; the answer follows its choice; the page for students holds no answer.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Hooks and check-in questions`.

### Task C3: Slides

**Files:** Create `slides.ts`, `SlidesEditor.tsx`. Test: `slides.test.ts`, `e2e/plans-slides.spec.ts`.

Each slide is shown as a small picture of it drawn with HTML, with the answer, notes and picture idea beside it, marked `Only in your notes`. Texts can be changed; slides can be removed and moved. `Approve and make the PowerPoint file` needs a unit: without one it asks which. The file goes into the unit's folder as `<title>.pptx` through `TeachingFiles.addFile`, gets the kind `slides`, and the page offers `Open` and `Show in Finder`. This is its `approveLabel`, with `needsUnit`, and the writing is its `prepare`. The file is written before the draft is marked approved; if writing fails the draft waits on, with the reason.

- [ ] **Step 1: Write the failing tests:** the unit has the file, and the library finds it by a word on a slide; pressing approve twice at once makes one file; approving a second deck of the same name gives `… (2).pptx`; the library folder gone gives a sentence and keeps the draft.
- [ ] **Step 2 to 4:** see them fail, implement, see them pass.
- [ ] **Step 5: Commit** with the message `Slide files from an approved draft`.

---

## Joining

### Task J1: The pieces together

**Files:** Modify whatever the joins need, `src/main/features/today/data-summary.ts`, `src/main/vault/export-all.ts`, `docs/handoff.md`. Create `e2e/claude-loop.spec.ts`.

- [ ] **Step 1: Write the failing test** `e2e/claude-loop.spec.ts`: from a unit ask for a lab, an outline and questions, and a rubric from a file; see what goes; send them as one batch; answer as Claude with one job failed; approve three and ask again for the fourth; ask for slides from the approved outline; approve them and find the file in the unit; the hand-off folder is empty at the end but for its two folders.
- [ ] **Step 2: Join the tracks,** one at a time, B first.
- [ ] **Step 3: Put right what only shows when joined:** one way to edit, save and leave on every screen; search box entries for outlines, question sets and waiting drafts; the same words for the same thing.
- [ ] **Step 4: Export.** `outlines/<title>.md` and `questions/<title>.md`. Requests and undecided drafts go into the CSV files like every table.
- [ ] **Step 5: The data-handling summary** now says what the hand-off sends: what she types in a form, the text or files of teaching materials she ticks, and topic labels; that she sees it before it goes; that the app puts no student record in it and cannot read them when it builds one; that the files lie unencrypted in the hand-off folder until the drafts are decided; and that what Anthropic may do with them depends on her plan and her privacy settings there, with the name of the setting. It does not claim that training is off. Each claim is tested as in Milestone 1. It stays one page.
- [ ] **Step 6: Try it with Claude.** In a cloud session, have a fresh agent with only the skill and the folder answer a real batch made by the app, once for each job type, and bring it in. This is not part of the suite.
- [ ] **Step 7: Run the whole suite and the packaged app.** Commit, push, and push the same commit to `mac-test/m3`. Expected from `scripts/wait-for-ci.sh mac-test/m3`: `test: success`, `mac: success`.

### Task J2: Mac checklist and version 0.4.0

- [ ] **Step 1: Write `docs/mac-checklist-m3.md`** in the form of the earlier ones: ask for a lab on enzymes, do it with Cowork and the folder, and see the draft arrive by itself; how long each draft took; whether the wait was clear; whether the three steps were enough; the same once without the folder; ask for an outline with two of her own files, and slides from it; the slide file opened in the program she uses (PowerPoint or Keynote), with no repair message and the answers in the notes; whether each draft was worth having, and what she had to change.
- [ ] **Step 2: Set the version `0.4.0`, run the whole suite and the packaged app.**
- [ ] **Step 3: Commit,** then the whole-branch review, then "Finishing a milestone" in `docs/handoff.md`. The release holds three files: two installers and the skill.

## Where each part of the spec is built

| Spec section 8, Milestone 3 | Task |
|---|---|
| Ask Claude on unit, lab and rubric screens, the outbox | A1 to A4 |
| Batch folder, attached materials, readable note | N2, F3 |
| Cowork, and a normal chat as the other way | A1, B1 |
| Watching `results/`, checking, listing | N1, N2, F3, B1 |
| Approve, edit, discard | B1, B2, B3, C1, C2, C3 |
| The five job types | Formats exist; A1 to A4, B2, B3, C1 to C3 |
| The app builds the PowerPoint file and files it | N3, C3 |
| The skill, zipped with each release | N5 |
| Import safety | N1, N2, F3 |
| No student data, with its test | F4, A4 |

## Choices made where the spec is silent

Copy these into the ledger when building starts.

- Approved outlines and question sets are kept in the app, with print, PDF and export, and not as files in the unit folder. They stay editable, and slides are made from them.
- Approving slides makes the file. Later changes are made in PowerPoint or Keynote.
- Text of a file goes inside the request when the app can read it. That makes the normal chat a matter of one file. The layout of the file is lost; `Send the file itself too` is there for that.
- A second answer from Claude never changes what she edited or approved.
- The app clears a batch from the folder once all its drafts are decided, because the skill counts a request without a result as waiting.
- `Look at these first` informs and never blocks. Only the schema blocks approving, with one exception: a rubric with two equal levels in a criterion, which scoring by number keys cannot handle.
- The app does not search a request for student names. That would need the code to read the roster, which the spec rules out. She sees everything that goes instead.
- Requests and decided drafts are deleted after 60 days.

## If time runs short

The loop with labs (N1, N2, F1 to F3, A1, B1, B2) is what the milestone is judged by, and is worth a release alone. Cut first: C2, then C3 with N3, then A4 and B3.
