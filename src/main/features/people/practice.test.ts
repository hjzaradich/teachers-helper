import { beforeEach, describe, expect, it } from 'vitest';
import comments from '../../content/comments.json';
import { practiceClasses, practiceTime, readSample, type PracticeClass } from '../../content/practice';
import { addTask } from '../../repos/tasks';
import { keepDraft } from '../../repos/drafts';
import { PlainError } from '../../plain-error';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { hasPractice, isPracticeClass, loadPractice, planSamples, removePractice } from './practice';
import { copyRubric, seedStarters } from './seed';

const now = new Date('2027-01-08T15:00:00Z');
const today = '2027-01-08';
let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  db.transaction(() => seedStarters(db, now));
});

// Stands in for the change to JPEG, which needs Electron. One byte longer, so that the sizes differ.
const toJpeg = (png: Buffer) => Buffer.concat([png, Buffer.from([0])]);
const plan = (content: PracticeClass[] = practiceClasses) => planSamples(content, toJpeg);
const load = (day = today, content: PracticeClass[] = practiceClasses) =>
  db.transaction(() => loadPractice(db, content, plan(content), day, now));
const remove = () => db.transaction(() => removePractice(db));
const count = (sql: string, params?: string[]) => db.get<{ n: number }>(sql, params)!.n;
/** Every row of every table. */
const dump = () =>
  Object.fromEntries(
    db
      .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .map(({ name }) => [name, db.all(`SELECT * FROM "${name}"`).map((row) => JSON.stringify(row)).sort()]),
  );

const students = practiceClasses.flatMap((c) => c.students);
const entries = practiceClasses.flatMap((c) => c.assignments.flatMap((a) => a.entries));
const idOf = (name: string, period: string) =>
  db.get<{ id: string }>(
    `SELECT student.id FROM student JOIN enrolment ON enrolment.student_id = student.id
     JOIN class ON class.id = enrolment.class_id WHERE student.name = ? AND class.name = ?`,
    [name, practiceClasses.find((c) => c.key === period)!.title],
  )!.id;

function addRealClassWithNotes() {
  db.run(`
    INSERT INTO class(id, name, position, created_at) VALUES('real', 'Period 4', 0, '');
    INSERT INTO student(id, code, name, sort_name, created_at) VALUES('s1', 'AAAA', 'Ana Ruiz', 'Ruiz, Ana', ''), ('s2', 'BBBB', 'Bo Lind', 'Lind, Bo', '');
    INSERT INTO enrolment(class_id, student_id) VALUES('real', 's1'), ('real', 's2');
    INSERT INTO seat(class_id, student_id, row, col) VALUES('real', 's1', 0, 0);
    INSERT INTO keep_apart(class_id, student_a, student_b) VALUES('real', 's1', 's2');
    INSERT INTO note(id, student_id, tag_id, text, source, day, at) SELECT 'n', 's1', id, 'Neat bench.', 'page', '2027-01-05', '' FROM tag WHERE name = 'Praise';
    INSERT INTO assignment(id, title, day, created_at) VALUES('a', 'Real lab', '2027-01-05', '');
    INSERT INTO assignment_class(assignment_id, class_id) VALUES('a', 'real');
    INSERT INTO rubric(id, assignment_id, title, updated_at) VALUES('r', 'a', 'Mine', '');
    INSERT INTO criterion(id, rubric_id, name, weight, position) VALUES('cr', 'r', 'Claim', 1, 0);
    INSERT INTO level(id, criterion_id, points, description) VALUES('l', 'cr', 4, 'Good');
    INSERT INTO score(assignment_id, student_id, status, updated_at) VALUES('a', 's1', 'scored', '');
    INSERT INTO criterion_score(student_id, criterion_id, level_id) VALUES('s1', 'cr', 'l');
    INSERT INTO comment(id, kind, topic, text, created_at) VALUES('saved', 'praise', 'Bench', 'Neat, {name}.', '');
    INSERT INTO sample(id, student_id, assignment_id, title, type, bytes, day, at, key) VALUES('sm', 's1', 'a', 'Graph', 'image/jpeg', 1, '2027-01-05', '', x'00');
  `);
  addTask(db, { title: 'Call back', link: { kind: 'student', id: 's1' } }, now);
}

describe('planSamples', () => {
  it('gives every sample of every student an id of its own', () => {
    const planned = plan();
    expect(planned).toHaveLength(students.flatMap((s) => s.samples).length);
    expect(new Set(planned.map((p) => p.id)).size).toBe(planned.length);
    const priya = planned.filter((p) => p.student === 'priya-raman');
    expect(priya.map((p) => [p.index, p.file])).toEqual([
      [0, 'leaf-disk-graph.png'],
      [1, 'gene-poster.png'],
      [2, 'enzyme-data-table.png'],
    ]);
  });
});

describe('loadPractice', () => {
  it('loads, removes and loads again, leaving nothing behind', () => {
    const before = dump();
    load();
    const loaded = dump();
    expect(loaded).not.toEqual(before);
    remove();
    expect(dump()).toEqual(before);
    load();
    remove();
    expect(dump()).toEqual(before);
  });

  it('takes along what was half typed in a rubric of it, and nothing else of that kind', () => {
    addRealClassWithNotes();
    load();
    const { id } = db.get<{ id: string }>("SELECT rubric.id FROM rubric JOIN assignment ON assignment.id = assignment_id WHERE practice")!;
    for (const key of [id, 'r', 'new']) keepDraft(db, `rubric:${key}`, '{}', now);
    remove();
    expect(db.all('SELECT key FROM draft ORDER BY key')).toEqual([{ key: 'rubric:new' }, { key: 'rubric:r' }]);
  });

  it('never touches a real class', () => {
    addRealClassWithNotes();
    const before = dump();
    load();
    remove();
    expect(dump()).toEqual(before);
  });

  it('gives a practice class another name where a class of hers has it', () => {
    db.run("INSERT INTO class(id, name, position, practice, created_at) VALUES('hers', 'period 3 biology', 0, 0, '')");
    load();
    const names = db.all<{ name: string }>('SELECT name FROM class ORDER BY position').map((c) => c.name);
    expect(names).toContain('Period 3 Biology (practice)');
    expect(names).not.toContain('Period 3 Biology');
    expect(names).toHaveLength(practiceClasses.length + 1);
  });

  it('loads all of it', () => {
    const samples = plan();
    db.transaction(() => loadPractice(db, practiceClasses, samples, today, now));
    expect(count('SELECT count(*) n FROM class WHERE practice = 1')).toBe(practiceClasses.length);
    expect(count('SELECT count(*) n FROM student WHERE practice = 1')).toBe(students.length);
    expect(count('SELECT count(*) n FROM enrolment')).toBe(students.length);
    expect(count('SELECT count(*) n FROM seat')).toBe(students.filter((s) => s.seat).length);
    expect(count('SELECT count(*) n FROM keep_apart')).toBe(practiceClasses.flatMap((c) => c.keepApart).length);
    expect(count('SELECT count(*) n FROM note WHERE tag_id IS NOT NULL')).toBe(students.flatMap((s) => s.notes).length);
    expect(count('SELECT count(*) n FROM contact')).toBe(students.flatMap((s) => s.contacts).length);
    expect(count('SELECT count(*) n FROM comment_use')).toBe(entries.flatMap((e) => e.comments).length);
    expect(count('SELECT count(*) n FROM criterion_score')).toBe(entries.flatMap((e) => e.points).filter((p) => p !== null).length);
    expect(count('SELECT count(*) n FROM score WHERE late = 1')).toBe(entries.filter((e) => e.late).length);
    expect(db.all<{ id: string }>('SELECT id FROM sample ORDER BY id').map((r) => r.id)).toEqual(samples.map((s) => s.id).sort());
    const first = samples[0]!;
    const row = db.get<{ bytes: number; type: string; key: Uint8Array }>('SELECT bytes, type, key FROM sample WHERE id = ?', [first.id])!;
    expect([row.bytes, row.type]).toEqual([readSample(first.file).length + 1, 'image/jpeg']);
    // The key that the file is written with.
    expect(Buffer.from(row.key)).toEqual(first.key);
  });

  it('takes no noticeably long time', () => {
    const start = performance.now();
    load();
    // About 0.1 s here. Loose, so that a busy machine does not fail it.
    expect(performance.now() - start).toBeLessThan(5000);
  });

  const notesTagged = (name: string) =>
    count('SELECT count(*) n FROM note JOIN tag ON tag.id = note.tag_id WHERE tag.name = ?', [name]);
  const written = (tag: string) => students.flatMap((s) => s.notes).filter((n) => n.tag === tag).length;
  const allNotes = students.flatMap((s) => s.notes).length;

  it('gives a note whose tag she renamed the tag of the same tone', () => {
    db.run("UPDATE tag SET name = 'Worry' WHERE name = 'Concern'");
    db.run("UPDATE tag SET name = 'Kudos' WHERE name = 'Praise'");
    load();
    expect(notesTagged('Worry')).toBe(written('Concern'));
    expect(notesTagged('Kudos')).toBe(written('Praise'));
    expect(count('SELECT count(*) n FROM note WHERE tag_id IS NULL')).toBe(0);
  });

  it('leaves out Concern notes when no corrective tag is left, and no other note', () => {
    db.run("DELETE FROM tag WHERE name IN ('Concern', 'Praise')");
    load();
    expect(written('Concern')).toBeGreaterThan(0);
    expect(count('SELECT count(*) n FROM note')).toBe(allNotes - written('Concern'));
    expect(count('SELECT count(*) n FROM note WHERE tag_id IS NULL')).toBe(written('Praise'));
  });

  it('does not trust a tag of the same name whose tone she changed', () => {
    db.run("UPDATE tag SET tone = 'positive' WHERE name = 'Concern'");
    load();
    expect(count('SELECT count(*) n FROM note')).toBe(allNotes - written('Concern'));
    expect(notesTagged('Concern')).toBe(0);
  });

  it('is refused while the practice class is loaded', () => {
    load();
    const before = dump();
    expect(() => load()).toThrow(PlainError);
    expect(dump()).toEqual(before);
  });

  it('puts nothing in the future, whatever the day', () => {
    for (const day of ['2027-01-04', '2027-01-09', '2027-03-01']) {
      load(day);
      for (const table of ['note', 'contact', 'assignment', 'sample']) {
        expect(db.get<{ day: string }>(`SELECT max(day) day FROM ${table}`)!.day <= day, table).toBe(true);
      }
      remove();
    }
  });

  it('has a Final assignment only where nobody is left open', () => {
    load();
    expect(count('SELECT count(*) n FROM assignment_class WHERE final_at IS NOT NULL')).toBe(
      practiceClasses.flatMap((c) => c.assignments).filter((a) => a.state === 'final').length,
    );
    expect(
      db.all(
        `SELECT 1 FROM assignment_class JOIN enrolment ON enrolment.class_id = assignment_class.class_id
         LEFT JOIN score ON score.assignment_id = assignment_class.assignment_id AND score.student_id = enrolment.student_id
         WHERE final_at IS NOT NULL AND (score.status IS NULL OR score.status = 'open')`,
      ),
    ).toEqual([]);
  });

  it('stores a preferred name only where it is not the first word of the name', () => {
    load();
    const preferred = (name: string) => db.get('SELECT preferred_name, sort_name FROM student WHERE name = ?', [name]);
    expect(preferred('Priya Raman')).toEqual({ preferred_name: '', sort_name: 'Raman, Priya' });
    expect(preferred('Alexandra Petrova')).toEqual({ preferred_name: 'Sasha', sort_name: 'Petrova, Alexandra' });
    expect(preferred('Mei Lin Zhao')).toEqual({ preferred_name: 'Mei Lin', sort_name: 'Zhao, Mei Lin' });
    expect(preferred('Theo van der Meer')).toEqual({ preferred_name: '', sort_name: 'van der Meer, Theo' });
  });

  it('gives an assignment of two classes one row and one rubric', () => {
    load();
    const all = practiceClasses.flatMap((c) => c.assignments);
    const keys = new Set(all.map((a) => a.key));
    expect(keys.size).toBeLessThan(all.length);
    expect(count('SELECT count(*) n FROM assignment')).toBe(keys.size);
    expect(count('SELECT count(*) n FROM rubric WHERE assignment_id IS NOT NULL')).toBe(keys.size);
    expect(count('SELECT count(*) n FROM assignment_class')).toBe(all.length);
  });

  it('keeps the levels of a half-scored entry, and leaves it open', () => {
    load();
    const c = practiceClasses.find((x) => x.key === 'period-3')!;
    const a = c.assignments.find((x) => x.entries.some((e) => e.status === 'not-scored' && e.points.some((p) => p !== null)))!;
    const entry = a.entries.find((e) => e.status === 'not-scored' && e.points.some((p) => p !== null))!;
    const student = idOf(c.students.find((s) => s.key === entry.student)!.name, c.key);
    const assignment = db.get<{ id: string }>('SELECT id FROM assignment WHERE title = ?', [a.title])!.id;
    expect(db.get('SELECT status FROM score WHERE assignment_id = ? AND student_id = ?', [assignment, student])).toEqual({
      status: 'open',
    });
    const levels = db.all<{ position: number; points: number }>(
      `SELECT criterion.position, level.points FROM criterion_score
       JOIN level ON level.id = criterion_score.level_id JOIN criterion ON criterion.id = criterion_score.criterion_id
       JOIN rubric ON rubric.id = criterion.rubric_id
       WHERE student_id = ? AND rubric.assignment_id = ? ORDER BY criterion.position`,
      [student, assignment],
    );
    expect(levels).toEqual(entry.points.flatMap((points, position) => (points === null ? [] : [{ position, points }])));
    // Nobody who has not been started on has a row.
    const untouched = a.entries.find((e) => e.status === 'not-scored' && e.points.length === 0)!;
    const other = idOf(c.students.find((s) => s.key === untouched.student)!.name, c.key);
    expect(db.all('SELECT 1 FROM score WHERE assignment_id = ? AND student_id = ?', [assignment, other])).toEqual([]);
  });

  it('gives every level from the rubric of an assignment the student has a score on', () => {
    load();
    expect(
      db.all(
        `SELECT 1 FROM criterion_score
         JOIN level ON level.id = criterion_score.level_id
         JOIN criterion ON criterion.id = criterion_score.criterion_id
         JOIN rubric ON rubric.id = criterion.rubric_id
         LEFT JOIN score ON score.assignment_id = rubric.assignment_id AND score.student_id = criterion_score.student_id
         WHERE level.criterion_id <> criterion.id OR score.status IS NULL OR score.status NOT IN ('open', 'scored')`,
      ),
    ).toEqual([]);
  });

  it('writes comments with the preferred name, and links them to the bank entry she still has', () => {
    db.run("DELETE FROM comment WHERE kind = 'praise' AND topic = 'Hypothesis'");
    load();
    const uses = db.all<{ kind: string | null; topic: string | null; comment_id: string | null; text: string }>(
      'SELECT kind, topic, comment_id, text FROM comment_use',
    );
    expect(uses.filter((u) => u.text.includes('{name}'))).toEqual([]);
    for (const u of uses) {
      const gone = u.kind === null || (u.kind === 'praise' && u.topic === 'Hypothesis');
      expect(u.comment_id === null, `${u.kind} ${u.topic}`).toBe(gone);
    }
    expect(uses.some((u) => u.kind === 'praise' && u.topic === 'Hypothesis')).toBe(true);
    expect(
      count(
        `SELECT count(*) n FROM comment_use JOIN comment ON comment.id = comment_use.comment_id
         WHERE comment.kind <> comment_use.kind OR comment.topic <> comment_use.topic`,
      ),
    ).toBe(0);
  });

  it('takes a name with a dollar sign as it is, and finds the criterion by name', () => {
    const bank = comments.find((c) => c.kind === 'praise' && c.topic === 'Hypothesis')!;
    const odd: PracticeClass = {
      key: 'odd',
      title: 'Odd',
      grid: { rows: 1, columns: 1 },
      keepApart: [],
      students: [{ key: 'x', name: '$& Person', preferredName: '$&', notes: [], contacts: [], samples: [] }],
      assignments: [
        {
          key: 'lab',
          title: 'Lab',
          rubric: 'lab-report',
          when: { weeksAgo: 1, weekday: 1 },
          state: 'draft',
          entries: [
            {
              student: 'x',
              status: 'scored',
              late: false,
              points: [4, 3, 2, 1, 4, 3],
              comments: [{ criterion: 'Data', kind: 'praise', topic: 'Hypothesis' }],
            },
          ],
        },
      ],
    };
    load(today, [odd]);
    const { at } = practiceTime({ weeksAgo: 1, weekday: 1 }, today);
    expect(db.all('SELECT text, at, name FROM comment_use JOIN criterion ON criterion.id = criterion_id')).toEqual([
      { text: bank.text.split('{name}').join('$&'), at, name: 'Data' },
    ]);
  });
});

describe('removePractice', () => {
  it('names the sample files to delete', () => {
    addRealClassWithNotes();
    const samples = plan();
    db.transaction(() => loadPractice(db, practiceClasses, samples, today, now));
    expect(remove().sampleIds.sort()).toEqual(samples.map((s) => s.id).sort());
    expect(remove().sampleIds).toEqual([]);
  });

  it('keeps a comment she saved while practising, and drops a task about a practice student', () => {
    load();
    db.run("INSERT INTO comment(id, kind, topic, text, created_at) VALUES('new', 'praise', 'Bench', 'Neat, {name}.', '')");
    const student = db.get<{ id: string }>('SELECT id FROM student')!.id;
    addTask(db, { title: 'Call back', link: { kind: 'student', id: student } }, now);
    remove();
    expect(count("SELECT count(*) n FROM comment WHERE id = 'new'")).toBe(1);
    expect(count('SELECT count(*) n FROM task')).toBe(0);
  });
});

describe('what she makes for practice students while practising', () => {
  it('goes with the practice class', () => {
    addRealClassWithNotes();
    const before = dump();
    load();
    const cls = db.get<{ id: string }>('SELECT id FROM class WHERE practice ORDER BY position')!.id;
    const [a, b] = db.all<{ id: string }>('SELECT student_id id FROM enrolment WHERE class_id = ? LIMIT 2', [cls]).map((r) => r.id);
    const practice = isPracticeClass(db, cls) ? 1 : 0;
    const tag = db.get<{ id: string }>("SELECT id FROM tag WHERE name = 'Praise'")!.id;
    db.run("INSERT INTO note(id, student_id, tag_id, text, source, day, at) VALUES('mine', ?, ?, 'Helped.', 'page', ?, '')", [a!, tag, today]);
    db.run("INSERT INTO note_draft(student_id, tag_id, text) VALUES(?, ?, 'Half a')", [a!, tag]);
    db.run("INSERT INTO conference_sheet(student_id, content, updated_at) VALUES(?, '{}', '')", [a!]);
    db.run("INSERT INTO group_member(class_id, student_id, group_no) VALUES(?, ?, 1)", [cls, a!]);
    db.run('INSERT INTO picked(class_id, student_id, position) VALUES(?, ?, 0)', [cls, b!]);
    db.run("INSERT INTO assignment(id, title, day, practice, created_at) VALUES('hand', 'Quiz', ?, ?, '')", [today, practice]);
    db.run("INSERT INTO assignment_class(assignment_id, class_id) VALUES('hand', ?)", [cls]);
    db.transaction(() => copyRubric(db, db.get<{ id: string }>('SELECT id FROM rubric WHERE starter_key IS NOT NULL')!.id, 'hand', now));
    db.run("INSERT INTO score(assignment_id, student_id, status, updated_at) VALUES('hand', ?, 'missing', '')", [a!]);
    db.run(
      `INSERT INTO sample(id, student_id, assignment_id, title, type, bytes, day, at, key)
       VALUES('added', ?, 'hand', 'Photo', 'image/jpeg', 1, ?, '', x'00')`,
      [a!, today],
    );
    expect(remove().sampleIds).toContain('added');
    expect(dump()).toEqual(before);
  });
});

describe('isPracticeClass', () => {
  it('tells a practice class from hers', () => {
    addRealClassWithNotes();
    load();
    expect(isPracticeClass(db, 'real')).toBe(false);
    expect(isPracticeClass(db, db.get<{ id: string }>('SELECT id FROM class WHERE practice')!.id)).toBe(true);
    expect(isPracticeClass(db, 'gone')).toBe(false);
  });
});

describe('hasPractice', () => {
  it('is true only while the practice class is loaded', () => {
    addRealClassWithNotes();
    expect(hasPractice(db)).toBe(false);
    load();
    expect(hasPractice(db)).toBe(true);
    remove();
    expect(hasPractice(db)).toBe(false);
  });
});
