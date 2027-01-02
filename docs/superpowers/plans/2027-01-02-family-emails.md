# Progress Emails to Families Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task (spec section 2, decision 9). Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** planned 2027-01-02, not started. Waits for the project owner's yes and for the teacher's answers under "Three facts that are open". Nothing here is built.

**Goal:** The teacher picks a template and some families, the app fills in each student's details on her Mac, and she checks each message and sends it herself from her own email or the school's system.

**Architecture:** Claude writes only templates with blanks, through the hand-off that exists. A new `families` feature in the main process fills the blanks from final scores, keeps the messages in the encrypted file, and hands one at a time to the mail program through a `mailto:` link, or to the clipboard. Two halves that may not touch: `email-templates` can reach Claude and never a student, `families` reads students and never makes a request.

**Tech Stack:** As the app. No new dependency, no mail library, no network.

**Spec:** `docs/superpowers/specs/2027-01-01-teachers-helper-design.md`, sections 2, 3, 4 and 7, and the appendix row "Family contact details and contact rules". Of that row this plan covers only the email drafts. The contact log views, follow-up reminders and "who to meet first" get their own plan. No change to section 2 is needed.

---

# Design

## What she does

1. **Once:** on `Settings`, under `Messages to families`, she enters what the school told her: how messages go out, and whether scores and missing work may be in them. Until then only the practice class can be used.
2. **A template:** she asks Claude for one, or types one. It holds blanks such as `{name}` and `{missing}`. She reads and approves it like any other draft.
3. **Choose families:** from a class, `Message families`. She picks a template and ticks students. Each row shows what helps her choose: missing work, latest final score, last family contact. Nobody is ticked for her.
4. **Check each one:** the messages come up one after the other, with the details filled in and the text open to edit. `Open in my email` opens that one and no other. She presses send there.
5. **`I sent it`** adds a family contact to the student's timeline and takes the message out of the app.

```
┌ Message 2 of 9 ─ Jordan K. ─ Period 3 ───────────────┐
│ To       Ms. K.  <…>                                  │
│ Subject  Period 3 Biology: an update                  │
│ Dear Ms. K.,                                          │
│ I want to tell you how Jordan is doing in Period 3.   │
│ These are not turned in yet:                          │
│   Enzyme lab report (Jan 14)                          │
│ {note}   ← write your sentence here                   │
│   From your notes: "helped her table set up" [Use]    │
│                                                       │
│ [Discard]   [Skip]   [Open in my email]   [I sent it] │
└───────────────────────────────────────────────────────┘
```

## The blanks

| Blank | Becomes | If there is nothing to fill in |
|---|---|---|
| `{family}` | The family member's name as she typed it | `family of Jordan`, so `Dear {family},` always reads well |
| `{name}` | Preferred or first name, as in the comment bank | Always there |
| `{class}` | The name of the class she started from | Always there |
| `{scores}` | Up to three latest final scores, one a line: `Enzyme lab report: 82%` | No message is made, and she is told why |
| `{missing}` | Work marked missing on final assignments, one a line with its date | The same |
| `{note}` | Nothing. She writes a sentence, or takes one of up to three notes with a positive tag | Cannot be opened until it is replaced |

**There is no blank for the current grade.** The app does not know it: the school's gradebook is the official record, and its categories, weights and late rules are not in the app. An average of the app's own scores could contradict the grade a family sees. She can type the grade herself, or send `{scores}`. A `{grade}` blank can come with the gradebook work in the spec's appendix.

## Three facts that are open

Each is a setting, so an answer changes a setting and the order of work, not the design.

**1. Which email program does she use?**

| Answer | Setting `mail` | What happens |
|---|---|---|
| A Mac app, such as Apple Mail or Outlook | `app` | The whole message opens as a draft. Above the length limit it goes as in the next row |
| Gmail or Outlook in a browser | `web` | A draft opens with the address and subject. The text is copied, and she pastes it. Reason: with a link, a web mail program gets the text as part of a web address, which the browser keeps in its history |
| School email does not work on her own Mac | `paste` | The address stands above the message with `Copy message`, and nothing opens |

**2. Must she use the school's own messaging system?**

| Answer | What changes |
|---|---|
| No | Setting `channel` is `email`, and the rest is as above |
| Yes, for everything | `channel` is `school-system`: she copies each message and pastes it there. Task E4 (addresses) is not built, and no family address is ever kept. `I sent it` records a `message`, not an `email` |
| Only for messages to a whole class | As "No", since these messages are for one family each |
| The system fills in a spreadsheet by itself | Still `school-system`, one message at a time. Exporting one would hand student details to another service in bulk. That is a new decision for the project owner, once the school has approved it |

**3. May grades be in an email?**

| Answer | Settings | What changes |
|---|---|---|
| Yes | `scores` and `missing` on | All blanks work |
| Missing work yes, grades no | `missing` on | Templates with `{scores}` cannot be used, and say why |
| No, or not known yet | Both off. The app remembers which of the two it was | Only `{family}`, `{name}`, `{class}` and `{note}`. The template asks the family to look in the school's gradebook or to write back |

The app cannot tell whether she types a grade by hand. The page says what she entered as the school's rule.

**What can be built before the answers:** E1, E2, E3 and E6 hold for every answer, and so does copying in E5. E4 and opening in E5 wait for fact 2. Recommended: wait for facts 2 and 3 before starting at all, because real students wait for the school's yes anyway.

## Choices made here

- **One message, one address.** Two family members get two messages, so that neither sees the other's address. They may not be in contact.
- **No bulk send and no "open all".** One press opens one message that she has just seen. That press is the approval that spec section 4, rule 1 asks for.
- **No student in the subject.** Subjects show on lock screens. `{name}`, `{scores}`, `{missing}`, `{note}` and `{family}` are refused there.
- **Concern notes are never shown or filled in,** and no note goes in unless she presses `Use`. As on conference sheets.
- **The sent text is not kept.** Her mail program has it. The app keeps a family contact: day, method, and the template's title as the topic.
- **Least possible about families:** a name and an address. No phone, relation or language. Whom not to contact is the school's record, and the page says to check there first.
- **The link limit is 1,800 characters,** counted after encoding. Published figures go from about 2,000 for Outlook on Windows to far more for Apple Mail, and none was found for Outlook on the Mac. Above it the text is copied. The Mac checklist tries it in her own program.
- **No translation.** Claude could write a template in another language, but she could not check it. The school's interpreter route is hers to use.

## Not in this plan

Contact log views, reminders, scheduled sending, attachments, replies, whole-class announcements, spreadsheet export, a computed grade.

---

# Tasks

## Global Constraints

- Everything under Global Constraints in the plans of Milestones 0 to 3 still holds: public repository, made-up students only, no network, no compiled add-ons, every table change in a numbered migration, every screen usable by keyboard.
- **No student data in a request.** `src/main/features/email-templates/` and `src/main/handoff/` may not read a student table, nor import from `families`. A filled message never goes to Claude.
- **Nothing is sent by the app.** It opens a draft or fills the clipboard. Its words say `opened`, never `sent`, until she presses `I sent it`.
- Logs hold channel names and error codes only: no address, subject, text, link or error message.
- Only final work counts, by `isScoreFinal`.
- Names in code and in the app's words: the screen is `Message families`, one is a `message`, a pattern is a `template`.
- The branch is named when building starts. Until 0.4.0 is published, no branch beginning `m4-`.

## Review Focus

1. **The wrong family gets it:** another student's name in the text, or an address changed after the message was made. She is warned, and the address is read again at the moment of opening. (E3, E5)
2. **The facts changed after filling in:** an assignment was taken back from final, or a missing lab was scored. The message is not opened as it stands. (E3)
3. **Awkward text:** `&`, `?`, `%`, `#`, emoji, line breaks, `$&`, a title that contains `{note}`, an address with a comma or a line break in it. The draft opens whole, to one address. (E1)
4. **Nothing opens,** because no mail program is set up. She sees how to copy the message, and nothing is recorded as sent. (E5)
5. **A lock, quit or student deletion halfway through nine messages.** Her edits are there after unlocking; a deleted student's message and addresses are gone. (E2, E3)

## Files

| File | Does |
|---|---|
| `src/shared/template-formats.ts` | Templates, blanks, the school's rules, what is wrong with a template. Knows no student, and sits outside `families` so that the code for Claude may import it |
| `src/shared/families/fill.ts` | Fills the blanks for one student |
| `src/shared/families/mail-link.ts` | Checks an address, makes the link, says how a message is handed over |
| `src/shared/contract/families.ts`, `email-templates.ts` | The channels |
| `src/main/features/email-templates/` | Templates, and approving one from Claude. Knows no student |
| `src/main/features/families/` | Rules, addresses, facts, messages, opening |
| `src/main/handoff/family-message.ts` | The new job for Claude |
| `src/renderer/src/features/families/` | Settings panel, template pages, choosing, checking |

Order: E1 to E7. If fact 2 rules out email, E4 is left out, and of E5 only copying and `I sent it` are built.

### Task E1: Blanks and links

**Files:** Create `src/shared/template-formats.ts`, `src/shared/families/fill.ts`, `src/shared/families/mail-link.ts` and a `.test.ts` beside each.

**Interfaces:**
- Consumes: `fillName` and `Named` from `src/shared/grading/comment-text.ts`; `shortDay` from `src/shared/conference/draft.ts`.
- Produces:

```ts
// template-formats.ts
export const BLANKS = ['family', 'name', 'class', 'scores', 'missing', 'note'] as const;
export type Blank = (typeof BLANKS)[number];
/** Null is `I don't know yet`, and allows nothing. */
export interface Rules {
  channel: 'email' | 'school-system' | null;
  mail: 'app' | 'web' | 'paste' | null;
  scores: boolean | null;
  missing: boolean | null;
}
export interface Template { title: string; subject: string; body: string }
export const TEMPLATE_LIMITS = { title: 100, subject: 150, body: 3000 } as const;
/** Sentences for her. Empty if it can be used. */
export function templateProblems(template: Template, rules: Pick<Rules, 'scores' | 'missing'>): string[];
export const blanksLeft: (text: string) => Blank[];

// families/fill.ts
export interface Facts {
  student: Named; className: string; familyName: string;
  scores: { assignmentId: string; title: string; percent: number }[];
  missing: { assignmentId: string; title: string; day: string }[];
}
/** `{note}` stays. Braces in what is filled in become round brackets. `lacks` are the blanks with nothing to fill in. */
export function fillTemplate(text: string, facts: Facts): { text: string; lacks: ('scores' | 'missing')[] };

// families/mail-link.ts
export const MAIL_LINK_MAX = 1800;
export const isAddress: (text: string) => boolean;
/** With a body of null, only the address and the subject. */
export function mailLink(to: string, subject: string, body: string | null): string;
/** `to` is null without an address. 'whole' opens all of it, 'address' opens and she pastes the text, 'copy' opens nothing. */
export function handOverFor(rules: Rules, to: string | null, subject: string, body: string): 'whole' | 'address' | 'copy';
```

- [ ] **Step 1: Write the failing tests**

```ts
const facts: Facts = {
  student: { name: 'Jordan Kim', preferredName: '' }, className: 'Period 3', familyName: 'Ms. Kim',
  scores: [{ assignmentId: 'a', title: 'Enzyme lab', percent: 82.5 }],
  missing: [{ assignmentId: 'b', title: 'Use {note} & $& well', day: '2027-01-14' }],
};
it('fills every blank but the note, and reads no blank inside what it filled in', () => {
  expect(fillTemplate('Dear {family}, {name}, {class}\n{scores}\n{missing}\n{note}', facts)).toEqual({
    text: 'Dear Ms. Kim, Jordan, Period 3\nEnzyme lab: 82.5%\nUse (note) & $& well (Jan 14)\n{note}', lacks: [],
  });
});
it('names the family after the student when no name is known', () =>
  expect(fillTemplate('Dear {family},', { ...facts, familyName: '' }).text).toBe('Dear family of Jordan,'));
it('says which blanks have nothing in them', () =>
  expect(fillTemplate('{scores}{missing}', { ...facts, scores: [], missing: [] }).lacks).toEqual(['scores', 'missing']));
it('refuses what the school does not allow, a student in the subject, and a blank it does not know', () => {
  const off = { scores: false, missing: false };
  expect(templateProblems({ title: 'T', subject: '{class}', body: '{scores}' }, off)).toEqual([
    'This template uses {scores}, and you entered that scores may not be in messages to families.']);
  expect(templateProblems({ title: 'T', subject: 'About {name}', body: 'Hi' }, off)).toEqual([
    'Take {name} out of the subject. Subjects can show on a locked screen.']);
  expect(templateProblems({ title: 'T', subject: 'S', body: '{grade}' }, off)).toEqual([
    'The app cannot fill in {grade}. Type it yourself in each message, or take it out.']);
});
it('makes a link that comes apart into what went in', () => {
  const body = 'A & B? 50% #1\nDear family 🧪';
  const link = mailLink('kim@example.com', 'Period 3 & more', body);
  expect(link.startsWith('mailto:kim@example.com?subject=Period%203%20%26%20more&body=')).toBe(true);
  expect(decodeURIComponent(link.split('&body=')[1]!)).toBe(body.replace('\n', '\r\n'));
  expect(mailLink('kim@example.com', 'S', null)).toBe('mailto:kim@example.com?subject=S');
});
it.each(['a@example.com,b@example.com', 'a@example.com?bcc=b@example.com', 'a@example.com\nb', 'a b@example.com', 'a@', 'Kim <a@example.com>'])(
  'takes %j for no address', (text) => expect(isAddress(text)).toBe(false));
it('hands over by the rules, the address and the length', () => {
  const rules: Rules = { channel: 'email', mail: 'app', scores: null, missing: null };
  const fits = 'x'.repeat(MAIL_LINK_MAX - mailLink('a@example.com', 'S', '').length);
  expect(handOverFor(rules, 'a@example.com', 'S', fits)).toBe('whole');
  expect(handOverFor(rules, 'a@example.com', 'S', `${fits}x`)).toBe('address');
  expect(handOverFor({ ...rules, mail: 'web' }, 'a@example.com', 'S', 'x')).toBe('address');
  expect(handOverFor({ ...rules, mail: 'paste' }, 'a@example.com', 'S', 'x')).toBe('copy');
  expect(handOverFor({ ...rules, mail: null }, 'a@example.com', 'S', 'x')).toBe('copy');
  expect(handOverFor({ ...rules, channel: 'school-system' }, 'a@example.com', 'S', 'x')).toBe('copy');
  expect(handOverFor(rules, null, 'S', 'x')).toBe('copy');
});
it.each(['a.b+c@example.co.uk', "o'neil@example.com"])('takes %j', (text) => expect(isAddress(text)).toBe(true));
```

- [ ] **Step 2: Run** `npx vitest run src/shared/families src/shared/template-formats.test.ts`. Expected: FAIL, the modules do not exist.
- [ ] **Step 3: Implement.** `fillTemplate` goes through the text once with one regular expression and a function as the replacement. `isAddress` allows only ASCII letters, digits and ``.!#$%*+/=^_`{|}~'-`` before the `@`, and a host name with a dot after it, 254 characters at most. `mailLink` encodes the local part of the address with `encodeURIComponent`, and throws if `isAddress` is false.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `Families: blanks in a template, and the link to a mail program`, and push.

### Task E2: Tables, rules and templates

**Files:** Modify `src/main/vault/migrations.ts`, `src/shared/ipc-contract.ts`, `src/main/features/people/delete-all.ts` and `people/index.ts` (table lists). Create `src/shared/contract/families.ts`, `src/shared/contract/email-templates.ts`, `src/main/features/email-templates/{index,templates}.ts`, `src/main/features/families/{index,rules}.ts`, the settings panel and template pages in `src/renderer/src/features/families/`. Test: beside each, and `e2e/family-templates.spec.ts`.

**Interfaces:**
- Consumes: E1; `answer` from `src/main/ipc/answer.ts`.
- Produces, in the next free migration (6 when this was written):

```sql
CREATE TABLE email_template(id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('mine','claude')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE family_member(id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL, position INTEGER NOT NULL);
CREATE TABLE family_message(id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES student(id) ON DELETE CASCADE,
  member_id TEXT REFERENCES family_member(id) ON DELETE SET NULL, made_for TEXT, template_id TEXT REFERENCES email_template(id) ON DELETE SET NULL, class_id TEXT REFERENCES class(id) ON DELETE CASCADE,
  title TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
  facts TEXT NOT NULL, opened_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
```

```ts
// families.ts
'families:getRules': [void, Rules];
'families:setRules': [Rules, void];        // app_value 'family-rules'
// email-templates.ts
'emailTemplates:list': [void, { id: string; title: string }[]];
/** `unfinished` is what she typed that is over a limit or has no title. The last whole version is used until then. */
'emailTemplates:get': [{ id: string }, { id: string; saved: Template; unfinished: Template | null }];
'emailTemplates:add': [void, { id: string }];
'emailTemplates:save': [{ id: string; template: Template }, void];
'emailTemplates:delete': [{ id: string }, void];
// templates.ts
export function addTemplate(db: Db, template: Template & { source: 'mine' | 'claude' }, now: Date): string;
```

`made_for` is JSON `{ name, email }` of the family member as they were when the message was made, or null if it was made without an address. It tells a message whose address is gone from one that never had any.

Templates are saved as she types, in the way of `savePlan` in `src/main/features/plans/saved-plans.ts`: what does not fit yet goes to the `draft` table under `template:<id>`, and `template:` joins `TEACHING_DRAFTS` in `delete-all.ts`. A template is saved even if it cannot be used yet, and its page shows `templateProblems`. Three starters of the app's own ship as drafts to edit, seeded once through `starter_seed`: `Doing well`, `Missing work`, `A concern to talk about`. None uses `{scores}`.

- [ ] **Step 1: Write the failing tests.** In the unit tests:
  - a new vault has four times null in its rules, and an unreadable `family-rules` reads as the same
  - deleting a student removes their `family_member` and `family_message` rows, and keeps `email_template` and the rules
  - the same for `students:deleteAll`, whose change notice names both tables
  - starters are seeded once, and a deleted one does not come back
  - a body over `TEMPLATE_LIMITS` comes back as `unfinished` after a lock and after `students:deleteAll`, and `saved` is the last whole one
  - In `no-student-data.test.ts`, `email-templates` joins the folders that are looked through, and `families` joins the features that may not be imported.

  In the end-to-end test: she sets the rules, edits a starter, locks and unlocks while typing, and the text is there.
- [ ] **Step 2: Run** `npx vitest run src/main/features src/main/vault` and `xvfb-run -a npm run e2e -- --trace off family-templates`. Expected: FAIL.
- [ ] **Step 3: Implement.** The settings panel asks the three questions in the words of "Three facts that are open", with `I don't know yet` chosen at first for each.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `Families: rules from the school, and message templates`, and push.

### Task E3: Choose families and make messages

**Files:** Create `src/main/features/families/{facts,messages}.ts` with tests, and `Choose.tsx` and `Message.tsx` in the renderer feature. Modify `ClassPage.tsx` (link `Message families`), `src/renderer/src/App.tsx` (routes `/classes/:id/messages` and `/classes/:id/messages/:messageId`). Test: `e2e/family-messages.spec.ts`.

**Interfaces:**
- Consumes: E1, E2; `timeline`, `listNotes`, `namesAnyone`.
- Produces:

```ts
export function factsOf(db: Db, o: { studentId: string; classId: string; memberId: string | null }): Facts;

'families:choose': [{ classId: string }, { student: StudentRef; missing: number; latest: number | null; lastContact: string | null; addresses: number }[]];
'families:make': [{ classId: string; templateId: string; studentIds: string[] }, { made: string[]; left: { student: StudentRef; why: string }[] }];
'families:messages': [{ classId: string }, { id: string; student: StudentRef; openedAt: string | null }[]];
'families:message': [{ id: string }, {
  id: string; student: StudentRef; to: { name: string; email: string } | null; subject: string; body: string;
  handOver: 'whole' | 'address' | 'copy'; outdated: boolean; warnings: string[]; praise: string[]; openedAt: string | null }];
'families:saveMessage': [{ id: string; subject: string; body: string }, void];
'families:discard': [{ id: string }, void];
'families:refill': [{ id: string }, void];   // from the template as it is now. Her edits go, after a question. Refused if the template is gone
```

`make` makes one message for each address. With `channel` `school-system`, and for a practice student without an address, it makes one without an address. The practice class comes with none. A message that is there already for the same student, address and template is kept as it is.

- [ ] **Step 1: Write the failing tests:**
  - two addresses give two messages, each with one address and its own greeting
  - a student with no missing work is in `left` with `Has no missing work.` when the template uses `{missing}`; one without an address with `Has no family address.`
  - a missing mark on an assignment that is not final is not in `{missing}`; only the three newest final scores are in `{scores}`
  - a student in two classes: only work of the class she started from is in `{scores}` and `{missing}`
  - with `channel` null, or `email` with `mail` null, real students are refused with `First enter what your school allows, under Settings.`, and practice students are not
  - `outdated` is true after an assignment stops being final, after scores or missing work are no longer allowed and the message uses them, after the student left the class, and after the family member's name or address is no longer as in `made_for`
  - a subject or body that names any other student, by a surname alone too, has the warning `This message may name another student. Check that it belongs here.`; the student's own name and the family member's name give none in the body
  - the student's own name in the subject has the warning `The subject names the student. Subjects can show on a locked screen.`
  - text over `TEMPLATE_LIMITS` is kept, and only opening is refused
  - `praise` holds at most three notes, all with a positive tag, newest first; a Concern note is never there
  - nobody is ticked when the list opens (end to end); an edit is there after a lock (end to end)
- [ ] **Step 2: Run** `npx vitest run src/main/features/families` and the new end-to-end test. Expected: FAIL.
- [ ] **Step 3: Implement.** `facts` is stored as JSON and compared with `isDeepStrictEqual` against `factsOf` now. It holds only what the template used, so that an unrelated new score does not make a message outdated. A former member of the class gets no message. `namesAnyone` looks at the text after the student's own forms and the family member's name are taken out.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `Families: fill in and check messages`, and push.

### Task E4: Family addresses (after fact 2)

Not built if every message has to go through the school's system.

**Files:** Create `src/main/features/families/members.ts`, `src/shared/families/address-list.ts` with tests, `FamilyPanel.tsx` and `AddressList.tsx`. Modify `StudentPage.tsx`, `ClassPage.tsx`. Test: `e2e/family-addresses.spec.ts`.

**Interfaces:**
- Consumes: `isAddress`; `plainName` and `sortNameOf` from `src/shared/people/names.ts`.
- Produces:

```ts
export interface AddressRow { student: string; family: string; email: string }
/** From cells copied out of a spreadsheet: student, family member, address, in any order of columns. */
/** `students` tells the student's column from the family's. Between commas, a name written `Last, First` needs quotes. */
export function readAddressList(text: string, students: { name: string; sortName: string }[]): { rows: AddressRow[]; unread: string[]; unclear: boolean };
'families:members': [{ studentId: string }, { id: string; name: string; email: string }[]];
'families:saveMember': [{ id: string | null; studentId: string; name: string; email: string }, { id: string }];
'families:deleteMember': [{ id: string }, void];
'families:matchList': [{ classId: string; text: string }, { ready: (AddressRow & { studentId: string })[]; unclear: { row: AddressRow; why: string }[]; unread: string[] }];
'families:addList': [{ classId: string; members: { studentId: string; name: string; email: string }[] }, { added: number }];
```

- [ ] **Step 1: Write the failing tests:** tab and comma separated cells; `"Kim, Jordan"` and `Jordan Kim` match one student; two students with one name are `unclear` and never guessed; a row without an address is `unread`; an address the student has already, in other capitals, is not added twice; `saveMember` refuses what `isAddress` refuses; nothing is saved before she presses `Add` under the matched list (end to end).
- [ ] **Step 2: Run** `npx vitest run src/shared/families src/main/features/families`. Expected: FAIL.
- [ ] **Step 3: Implement.** The address column is the one where most cells are addresses, the student column the one that matches most names in the class. If two columns match equally many, the list is `unclear`, nothing is offered to add, and she is asked to put the student first. Under both forms stands `Check with the school who may be contacted before you add an address.`
- [ ] **Step 4: Run** the same and the end-to-end test. Expected: PASS.
- [ ] **Step 5: Commit** `Families: addresses, typed or pasted`, and push.

### Task E5: Open, copy and record

**Files:** Create `src/main/features/families/open.ts` with a test. Modify `src/main/windows/main-window.ts`, `Message.tsx`. Move `src/renderer/src/features/handoff/ask/copy-text.ts` to `src/renderer/src/copy-text.ts`. Test: `e2e/family-messages.spec.ts`.

**Interfaces:**
- Produces:

```ts
/** As openExternal, but waits and rejects. Its error can hold the link, so the caller logs no message. */
export function openLink(url: string): Promise<void>;   // main-window.ts
/** Checks everything again and changes nothing. What the page copies comes from here, and never from before. */
'families:ready': [{ id: string }, { handOver: 'whole' | 'address' | 'copy'; text: string }];
'families:open': [{ id: string; handOver: 'whole' | 'address' | 'copy' }, void];
'families:sent': [{ id: string }, void];
/** Within five seconds, and not after a lock: the message is back and the contact is gone. */
'families:undoSent': [{ id: string }, void];
```

- [ ] **Step 1: Write the failing tests:**
  - `ready` and `open` refuse while a blank is left (`Write your sentence in place of {note}.`), while `outdated`, over a limit, and when the message was made for an address that is no longer there (`This address was removed. Make the message again.`)
  - a refused message leaves the clipboard as it was (end to end); `open` refuses a `handOver` that is no longer the right one
  - `open` sets `opened_at`, and adds no contact
  - a link that cannot be opened gives `No email program opened. Use Copy message instead.`, and the log holds neither the address nor the text
  - `sent` adds one contact with the day, `email` (or `message` with `channel` `school-system`) and the title as the topic, and removes the message; a second press adds nothing; `undoSent` brings back the message with her edits and takes the contact away
  - end to end, on the practice class with an address of `example.com` added: `openExternalCalls` holds exactly one link, and with `mail` `web` that link has no `body`
- [ ] **Step 2: Run** `npx vitest run src/main/features/families` and the end-to-end test. Expected: FAIL.
- [ ] **Step 3: Implement.** On a press the page saves what she typed, asks `ready`, copies its text if `handOver` is `address` or `copy`, and then calls `open`. Copying has to come within the few seconds in which the browser still counts the click. If it fails, nothing opens and she is told to press again. After every opening it shows `Nothing opened? Copy the message and paste it into your email.` and the next message is one key away.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `Families: open a message in the mail program, and record what was sent`, and push.

### Task E6: Ask Claude for a template

**Files:** Create `src/main/handoff/family-message.ts`, `src/main/handoff/samples/family-message/`, `src/main/features/email-templates/approve.ts`, `src/renderer/src/features/handoff/ask/MessageForm.tsx`, `src/renderer/src/features/families/TemplateDraft.tsx`. Modify the lists that hold every job type: `draft-formats.ts`, `job-types.ts`, `samples.ts`, `ask.ts`, `ask-preview.ts`, `approve.ts`, `contract/handoff.ts`, `words.ts`, `forms.ts`, `DraftViews.ts`, `DraftPage.tsx`, `limits.ts`. Test: `no-student-data.test.ts`, `e2e/ask-message.spec.ts`.

**Interfaces:**
- Consumes: `addTemplate`, `templateProblems`, `TEMPLATE_LIMITS`.
- Produces the job type `family-message`:

```ts
export const familyMessageInputSchema = z.strictObject({
  situation: z.enum(['doing-well', 'slipping', 'missing-work', 'other']),
  about: z.string().trim().max(500),           // needed for 'other'
  tone: z.enum(['warm', 'plain']),
  blanks: z.array(z.enum(BLANKS)),             // filled in by the main process from the rules, and left out of `Ask`
  notes: z.string().trim().max(2000),
});
export const familyMessageSchema = z.strictObject({ title: line(100), subject: line(150), body: z.string().min(1).max(3000) });
```

The instructions say: write for any family, under 200 words, at a plain reading level; use only the blanks listed, spelled the same way, with `{family}` and `{name}` at least once each, and `{missing}` or `{scores}` only where the situation needs it; no student in the subject; never make up a name, grade, school or teacher; `{scores}` and `{missing}` stand on a line of their own; no diagnosis, no blame, nothing on health, accommodations or discipline; one clear thing the family can do, and an invitation to reply; plain text.

- [ ] **Step 1: Write the failing tests:** `asks()` in `no-student-data.test.ts` gains a `family-message`, and its check of every byte holds; `lookAt` gives the sentences of `templateProblems`, and one more if `{family}` or `{name}` is not in the body, and none for the sample answer; with scores not allowed, neither the input nor the instructions hold `scores`; approving gives an `email_template` with `source` `claude`. End to end: ask, import the sample answer, approve, and the template is on the list.
- [ ] **Step 2: Run** `npx vitest run src/main/handoff src/main/features/handoff`. Expected: FAIL.
- [ ] **Step 3: Implement.** `src/main/handoff/samples.test.ts` allows request code to import only the format files: add `template-formats` to that list, and nothing else. The form says `Do not name a student or family. The app fills in names later, on this Mac.` `features/handoff` learns which blanks are allowed from a module in `email-templates` that reads the one `app_value` row and nothing else. The request and result formats and the skill stay at version 1. Make the sample answer with Claude playing the teacher's session, as for the other jobs.
- [ ] **Step 4: Run** the same and the end-to-end test. Expected: PASS.
- [ ] **Step 5: Commit** `Claude hand-off: templates for messages to families`, and push.

### Task E7: What the rest of the app says about it

**Files:** Modify `src/main/features/today/data-summary.ts`, `src/main/features/conference/student-markdown.ts`, `src/main/vault/export-all-plans.ts`, the settings text for deleting student data, `src/main/content/school-questions.json`, `docs/handoff.md`. Create the Mac checklist for this version.

- [ ] **Step 1: Write the failing tests:** the data summary names family names and addresses among what is stored, says that a message she opens goes to her mail program, which may save drafts online at once, and that copied text is on the clipboard for other programs, and still fits one page; the export has family members on the student's page, templates as Markdown, and the three tables as CSV; removing the practice class leaves no message behind.
- [ ] **Step 2: Run** `npx vitest run src/main/features src/main/vault`. Expected: FAIL.
- [ ] **Step 3: Implement.** If E4 and opening were not built, the summary and the export say nothing of addresses or of a mail program, only of copied text. The summary's part about Claude names message templates too. In `school-questions.json`, the `family-contact` question also asks about scores in messages, and points to `Messages to families` in Settings. The Mac checklist, on the practice class with her own address as the family's: a short and a long message open whole in her mail program, line breaks and accents are right, `{missing}` is a list, and closing the draft unsent changes nothing in the app.
- [ ] **Step 4: Run** `npm run lint && npm run typecheck && npm test`, then `xvfb-run -a npm run e2e -- --trace off`. Expected: PASS.
- [ ] **Step 5: Commit** `Families: data page, export and checklist`, push, and follow "Finishing a milestone" in `docs/handoff.md`.

*Done when:* on the practice class she asks Claude for a missing-work template, approves it, ticks three students, checks three filled-in messages, opens one in her mail program, and finds it on that student's timeline after `I sent it`.
