import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Db } from '../../vault/db';
import { gradingDb, now } from '../grading/testing';
import { addContact, addNote } from '../people/notes';
import { createAssignment } from '../grading/assignments';
import { studentMarkdown, studentRecord } from './student-markdown';

let db: Db;
let templateId: string;
beforeEach(async () => ({ db, templateId } = await gradingDb()));
afterEach(() => db.close());

const page = (id = 'ada', fileOf: (id: string) => string | null = (sample) => `work samples/${sample}.jpg`) =>
  studentMarkdown(studentRecord(db, id), fileOf);
const note = (text: string, tagId: string | null = null) =>
  addNote(db, { studentId: 'ada', tagId, text, source: 'page' }, now);

/** What a reader of Markdown shows: escapes taken out, and a line break for two spaces at the end of a line. */
const read = (markdown: string) => markdown.replace(/ {2}$/gm, '').replace(/^\u00a0$/gm, '').replaceAll('\u00a0', ' ').replace(/\\([!-/:-@[-`{-~])/g, '$1');

it('holds the whole timeline, newest first, with drafts marked', () => {
  db.run("UPDATE student SET preferred_name = 'Addie', pronunciation = 'AY-da' WHERE id = 'ada'");
  db.run("INSERT INTO tag(id, name, tone, position) VALUES('t', 'Praise', 'positive', 0)");
  note('Helped a partner.', 't');
  addContact(db, { studentId: 'ada', method: 'in-person', topic: 'Lab safety', outcome: 'Agreed', day: '2027-01-07' }, now);
  db.run("INSERT INTO sample(id, student_id, title, type, bytes, day, at, key) VALUES('s', 'ada', 'Cell model', 'image/jpeg', 1, '2027-01-06', '', x'00')");
  const { id } = createAssignment(db, { title: 'Enzyme lab', day: '2027-01-05', rubricId: templateId, classIds: ['c1'] }, now);
  db.run("INSERT INTO score(assignment_id, student_id, status, late, updated_at) VALUES(?, 'ada', 'scored', 1, '')", [id]);
  const criteria = db.all<{ id: string; name: string }>(
    'SELECT criterion.id, name FROM criterion JOIN rubric ON rubric.id = rubric_id WHERE assignment_id = ? ORDER BY position', [id]);
  for (const criterion of criteria) {
    db.run("INSERT INTO criterion_score(student_id, criterion_id, level_id) SELECT 'ada', ?1, id FROM level WHERE criterion_id = ?1 AND points = 3", [criterion.id]);
  }
  db.run("INSERT INTO comment_use(id, student_id, assignment_id, criterion_id, text, at) VALUES('u', 'ada', ?, ?, 'Clear table.', '')", [id, criteria[1]!.id]);
  db.run("INSERT INTO comment_use(id, student_id, assignment_id, text, at) VALUES('v', 'ada', ?, 'Good work.', '')", [id]);

  expect(page()).toBe(`# Ada Test

- Preferred name: Addie
- Pronunciation: AY-da
- Code: ada
- Class: c1

## Friday, January 8, 2027: Note, Praise

Helped a partner.

## Thursday, January 7, 2027: Family contact, In person

Lab safety

Outcome: Agreed

## Wednesday, January 6, 2027: Work sample

Cell model

File: work samples/s.jpg

## Tuesday, January 5, 2027: Score for Enzyme lab

- Not final yet
- 75%
- Late
- Hypothesis: 3 of 4 points. Hypothesis 3
- Data: 3 of 4 points. Data 3
- Analysis: 3 of 4 points. Analysis 3
- Conclusion: 3 of 4 points. Conclusion 3
- Comment on Data: Clear table.
- Comment: Good work.
`);
  db.run("UPDATE assignment_class SET final_at = 'x'");
  expect(page()).toContain('\n- Final\n- 75%\n');
});

it('says what is missing, excused or not scored to the end', () => {
  for (const [title, status] of [['One', 'missing'], ['Two', 'excused'], ['Three', 'open']] as const) {
    const { id } = createAssignment(db, { title, day: '2027-01-05', rubricId: templateId, classIds: ['c1'] }, now);
    db.run("INSERT INTO score(assignment_id, student_id, status, late, updated_at) VALUES(?, 'ada', ?, 1, '')", [id, status]);
    if (status !== 'open') continue;
    db.run(`INSERT INTO criterion_score(student_id, criterion_id, level_id) SELECT 'ada', c.id, l.id FROM criterion c
      JOIN rubric r ON r.id = c.rubric_id JOIN level l ON l.criterion_id = c.id WHERE r.assignment_id = ? AND c.name = 'Data' AND points = 1`, [id]);
  }
  expect(page()).toContain('Score for One\n\n- Not final yet\n- Missing\n- Late\n');
  expect(page()).toContain('Score for Two\n\n- Not final yet\n- Excused\n- Late\n');
  expect(page()).toContain('- Scoring not finished\n- Late\n- Hypothesis: no level chosen\n- Data: 1 of 4 points. Data 1\n');
});

it('says so for a student with nothing yet, and which classes were left', () => {
  db.run("UPDATE enrolment SET left_on = '2027-01-08' WHERE student_id = 'ada'");
  expect(page()).toBe('# Ada Test\n\n- Code: ada\n- Left: c1, on Friday, January 8, 2027\n\nNothing has been recorded yet.\n');
});

it('marks made-up students, and says when the file of a sample is not there', () => {
  expect(page()).not.toContain('made up');
  db.run("UPDATE student SET practice = 1 WHERE id = 'ada'");
  db.run("INSERT INTO sample(id, student_id, title, type, bytes, day, at, key) VALUES('s', 'ada', 'Cell model', 'image/jpeg', 1, '2027-01-06', '', x'00')");
  expect(page('ada', () => null)).toMatch(/^Practice class: these students are made up\.\n\n# Ada Test\n/);
  expect(page('ada', () => null)).toContain('Cell model\n\nThe file could not be read, so it is not in this export.\n');
});

it.each([
  '# Not a heading', '- not a list\n- nor this', '1. not\n2) numbered', '> quote', '*stars* and _lines_ and `code`',
  'Title\n===', 'Title\n---', 'a | b\n--|--\nc | d', '<b>bold</b> &amp; [link](x)', 'back\\slash\\', '~~~\nfence', '***',
  'one\n\ntwo\nthree', '+ plus', '~~gone~~', '<!-- hidden -->', '![x](y)',
  'Plan:\n  - first\n      deeper\n\n  after', 'one\n\n\n\ntwo\n\n\n    # three',
])('gives the note %j back as typed', (text) => {
  note(text);
  const shown = page().split(': Note\n\n')[1]!.trimEnd();
  expect(read(shown)).toBe(text);
  for (const line of shown.split('\n')) expect(line).not.toMatch(/^\s*(#|[-+*>=|]|\d+[.)]\s|<|~~~|`)/);
  expect(shown).not.toMatch(/(?<!\\)[*`<[]/);
  // Every line stays a line.
  expect(shown.split('\n')).toHaveLength(text.split('\n').length);
  expect(shown).not.toMatch(/\S\n\S/);
});

it('keeps a note of several lines inside its item', () => {
  const { id } = createAssignment(db, { title: 'Lab #', day: '2027-01-05', rubricId: templateId, classIds: ['c1'] }, now);
  db.run("INSERT INTO comment_use(id, student_id, assignment_id, text, at) VALUES('v', 'ada', ?, 'One\n\n- two\nthree', '')", [id]);
  expect(page()).toContain('Score for Lab \\#\n');
  expect(page()).toContain('- Comment: One\n\n  \\- two  \n  three\n');
});
