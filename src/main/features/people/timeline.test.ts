import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TimelineEntry } from '../../../shared/contract/people';
import { practiceClasses } from '../../content/practice';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { addStudents, createClass, deleteClass, removeStudent } from './classes';
import { addContact, addNote } from './notes';
import { loadPractice, planSamples } from './practice';
import { insertRubric, seedStarters } from './seed';
import { timeline } from './timeline';

const now = new Date('2027-01-08T15:00:00');
let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  db.transaction(() => seedStarters(db, now));
});

type Score = Extract<TimelineEntry, { kind: 'score' }>;
const scores = (studentId: string) => timeline(db, studentId).filter((e): e is Score => e.kind === 'score');
const dayOf = (e: TimelineEntry) =>
  e.kind === 'note' ? e.note.day : e.kind === 'contact' ? e.contact.day : e.kind === 'sample' ? e.sample.day : e.day;
const idOf = (e: TimelineEntry) =>
  e.kind === 'note' ? e.note.id : e.kind === 'contact' ? e.contact.id : e.kind === 'sample' ? e.sample.id : e.assignmentId;

describe('the practice class', () => {
  it('has every kind in one list, newest first, once each', () => {
    const samples = planSamples(practiceClasses, () => Buffer.from('jpeg'));
    db.transaction(() => loadPractice(db, practiceClasses, samples, '2027-01-08', now));
    // No made-up student has all four, so one with samples and scores is given the other two.
    const everything = db.get<{ id: string }>(
      'SELECT id FROM student WHERE id IN (SELECT student_id FROM sample) AND id IN (SELECT student_id FROM score)',
    )!.id;
    addNote(db, { studentId: everything, tagId: null, text: 'Neat bench.', source: 'page' }, now);
    addContact(db, { studentId: everything, method: null, topic: 'Lab safety', outcome: '', day: '' }, now);
    const entries = timeline(db, everything);
    expect(new Set(entries.map((e) => e.kind))).toEqual(new Set(['note', 'score', 'contact', 'sample']));
    const days = entries.map(dayOf);
    expect(days).toEqual([...days].sort().reverse());
    expect(new Set(entries.map(idOf)).size).toBe(entries.length);
  });
});

describe('scores', () => {
  let first: string;
  let second: string;
  let ana: string;
  let criteria: ReturnType<typeof insertRubric>['criteria'];

  const make = (name: string) =>
    db.transaction(() => createClass(db, { name, students: [], schoolOk: true }, now)).id;

  beforeEach(() => {
    first = make('P1');
    second = make('P2');
    db.transaction(() => addStudents(db, first, [{ name: 'Ana Ruiz', sortName: 'Ruiz, Ana' }], now));
    ana = db.get<{ id: string }>('SELECT id FROM student')!.id;
    db.transaction(() => addStudents(db, second, [{ name: 'Ana Ruiz', sortName: '', studentId: ana }], now));
    db.run("INSERT INTO assignment(id, title, day, created_at) VALUES('a1', 'Cell lab', '2027-01-06', '')");
    for (const classId of [first, second]) {
      db.run("INSERT INTO assignment_class(assignment_id, class_id) VALUES('a1', ?)", [classId]);
    }
    const levels = [
      { points: 4, description: 'All' },
      { points: 2, description: 'Some' },
    ];
    criteria = insertRubric(
      db,
      {
        title: 'Lab',
        draft: false,
        assignmentId: 'a1',
        criteria: [
          { name: 'Method', weight: 1, levels },
          { name: 'Data', weight: 3, levels },
        ],
      },
      now,
    ).criteria;
  });

  const score = (status: string, late = false) =>
    db.run("INSERT INTO score(assignment_id, student_id, status, late, updated_at) VALUES('a1', ?, ?, ?, '')", [
      ana, status, late ? 1 : 0,
    ]);
  const choose = (criterion: number, points: number) =>
    db.run('INSERT INTO criterion_score(student_id, criterion_id, level_id) VALUES(?, ?, ?)', [
      ana, criteria[criterion]!.id, criteria[criterion]!.levels.get(points)!,
    ]);
  const comment = (id: string, criterion: number | null, text: string) =>
    db.run("INSERT INTO comment_use(id, student_id, assignment_id, criterion_id, text, at) VALUES(?, ?, 'a1', ?, ?, '')", [
      id, ana, criterion === null ? null : criteria[criterion]!.id, text,
    ]);
  const finalize = (classId: string) =>
    db.run("UPDATE assignment_class SET final_at = 'x' WHERE class_id = ?", [classId]);

  it('shows a score once for a student in two classes that share the assignment', () => {
    score('scored');
    choose(0, 4);
    choose(1, 2);
    expect(scores(ana)).toEqual([
      {
        kind: 'score', assignmentId: 'a1', classId: first, title: 'Cell lab', day: '2027-01-06', status: 'scored',
        late: false, percent: 62.5, final: false, comments: [],
      },
    ]);
  });

  it('is final if it is final in one of the classes, and shown through that one', () => {
    score('scored');
    finalize(second);
    expect(scores(ana)[0]).toMatchObject({ final: true, classId: second });
  });

  it('has no percent for missing work, even with levels chosen before', () => {
    score('missing');
    choose(0, 4);
    choose(1, 4);
    expect(scores(ana)[0]).toMatchObject({ status: 'missing', percent: null });
  });

  it('has no percent until every criterion has a level, or for excused work', () => {
    score('scored');
    choose(0, 4);
    expect(scores(ana)[0]!.percent).toBeNull();
    choose(1, 4);
    db.run("UPDATE score SET status = 'excused'");
    expect(scores(ana)[0]!.percent).toBeNull();
  });

  it('leaves out work with nothing on it yet', () => {
    expect(scores(ana)).toEqual([]);
    score('open');
    expect(scores(ana)).toEqual([]);
  });

  it.each([
    ['a level', () => choose(0, 4)],
    ['a comment', () => comment('c1', null, 'Neat')],
    ['a late mark', () => db.run('UPDATE score SET late = 1')],
  ])('shows open work that has %s', (_, add) => {
    score('open');
    add();
    expect(scores(ana)).toMatchObject([{ status: 'open', percent: null }]);
  });

  it('lists comments by criterion, then the ones about the whole work', () => {
    score('scored', true);
    comment('c1', null, 'Well done');
    comment('c2', 1, 'Label the axes');
    comment('c3', 0, 'Clear steps');
    expect(scores(ana)[0]).toMatchObject({
      late: true,
      comments: [
        { criterion: 'Method', text: 'Clear steps' },
        { criterion: 'Data', text: 'Label the axes' },
        { criterion: null, text: 'Well done' },
      ],
    });
  });

  it('is still shown after the student has left the classes', () => {
    score('scored');
    finalize(first);
    for (const classId of [first, second]) db.transaction(() => removeStudent(db, classId, ana, now));
    expect(scores(ana)).toMatchObject([{ final: true, classId: first }]);
  });

  it('is not final after a move, while the score in the new class can still change', () => {
    score('scored');
    finalize(first);
    db.run('UPDATE assignment_class SET final_at = NULL WHERE class_id = ?', [second]);
    db.transaction(() => removeStudent(db, first, ana, now));
    expect(scores(ana)).toMatchObject([{ final: false, classId: second }]);
  });

  it.each([
    ['a status', () => score('scored')],
    ['a level', () => choose(0, 4)],
    ['a comment', () => comment('c1', null, 'Neat')],
  ])('still lists work with %s after its class was deleted, as not final', (_, add) => {
    add();
    finalize(first);
    // Ana stays in another class, which was never given the assignment.
    const third = make('P3');
    db.transaction(() => addStudents(db, third, [{ name: 'Ana Ruiz', sortName: '', studentId: ana }], now));
    db.transaction(() => deleteClass(db, first));
    db.transaction(() => deleteClass(db, second));
    expect(scores(ana)).toMatchObject([{ assignmentId: 'a1', classId: null, final: false }]);
  });

  it('reads the criteria and comments in as many queries for many assignments as for one', () => {
    score('scored');
    choose(0, 4);
    comment('c1', 0, 'Clear steps');
    const read = () => {
      const spies = [vi.spyOn(db, 'all'), vi.spyOn(db, 'get')];
      const found = scores(ana);
      const asked = spies.flatMap((spy) => spy.mock.calls.map(([sql]) => sql));
      const queries = asked.filter((sql) => /\b(criterion|level|comment_use)\b/.test(sql)).length;
      spies.forEach((spy) => spy.mockRestore());
      return { found, queries };
    };
    const one = read();

    for (let n = 2; n <= 20; n++) {
      const id = `a${n}`;
      db.run("INSERT INTO assignment(id, title, day, created_at) VALUES(?, 'Quiz', '2027-01-05', ?)", [id, String(n + 100)]);
      db.run('INSERT INTO assignment_class(assignment_id, class_id) VALUES(?, ?)', [id, first]);
      const made = insertRubric(
        db,
        {
          title: 'Quiz',
          draft: false,
          assignmentId: id,
          criteria: [{ name: 'Answers', weight: 1, levels: [{ points: 4, description: 'All' }, { points: 1, description: 'One' }] }],
        },
        now,
      ).criteria[0]!;
      db.run('INSERT INTO criterion_score(student_id, criterion_id, level_id) VALUES(?, ?, ?)', [ana, made.id, made.levels.get(1)!]);
      db.run("INSERT INTO score(assignment_id, student_id, status, late, updated_at) VALUES(?, ?, 'scored', 0, '')", [id, ana]);
      db.run("INSERT INTO comment_use(id, student_id, assignment_id, text, at) VALUES(?, ?, ?, ?, '')", [`c${n}`, ana, id, id]);
    }
    const many = read();

    expect(many.queries).toBe(one.queries);
    // Each assignment still has its own rubric, level and comment.
    expect(many.found).toHaveLength(20);
    expect(many.found[0]).toEqual(one.found[0]);
    for (const { assignmentId, percent, comments } of many.found.slice(1)) {
      expect({ percent, comments }).toEqual({ percent: 25, comments: [{ criterion: null, text: assignmentId }] });
    }
  });
});
