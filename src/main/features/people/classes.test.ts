import { beforeEach, describe, expect, it } from 'vitest';
import { keepDraft, readDraft } from '../../repos/drafts';
import { addTask } from '../../repos/tasks';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import {
  addStudents,
  codeListDoc,
  createClass,
  deleteClass,
  deleteStudent,
  dropRosterDrafts,
  getClass,
  getRosterDraft,
  getStudent,
  isSchoolOk,
  listStudents,
  removeStudent,
  renameClass,
  setGrid,
  setRosterDraft,
  setSeat,
  updateStudent,
} from './classes';
import { practiceClasses } from '../../content/practice';
import { hasPractice, loadPractice, planSamples } from './practice';
import { seedStarters } from './seed';

const now = new Date('2027-01-08T15:00:00');
let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  db.transaction(() => seedStarters(db, now));
});

const typed = (name: string) => {
  const [first, ...last] = name.split(' ');
  return { name, sortName: last.length ? `${last.join(' ')}, ${first}` : name };
};
const make = (name: string, ...students: string[]) =>
  db.transaction(() => createClass(db, { name, students: students.map(typed), schoolOk: true }, now)).id;
const idOf = (name: string) => db.get<{ id: string }>('SELECT id FROM student WHERE name = ?', [name])!.id;
const roster = (classId: string) => getClass(db, classId).students.map((s) => s.name);
const studentNames = () => db.all<{ name: string }>('SELECT name FROM student ORDER BY name').map((s) => s.name);
const count = (table: string) => db.get<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)!.n;
const remove = (classId: string, studentId: string) => db.transaction(() => removeStudent(db, classId, studentId, now));
const add = (classId: string, ...entries: { name: string; sortName: string; studentId?: string }[]) =>
  db.transaction(() => addStudents(db, classId, entries, now));

function addNoteAndSample(studentId: string, sampleId = 'sm') {
  db.run("INSERT INTO note(id, student_id, text, source, day, at) VALUES(?, ?, 'Neat bench.', 'page', '2027-01-05', '')", [
    `n-${studentId}`, studentId,
  ]);
  db.run(
    `INSERT INTO sample(id, student_id, title, type, bytes, day, at, key) VALUES(?, ?, 'Graph', 'image/jpeg', 1, '2027-01-05', '', x'00')`,
    [sampleId, studentId],
  );
}
function addPracticeClass() {
  db.run("INSERT INTO class(id, name, position, practice, created_at) VALUES('pc', 'Practice 1', 9, 1, '')");
  db.run("INSERT INTO student(id, code, name, sort_name, practice, created_at) VALUES('ps', 'PPPP', 'Bo Lind', 'Lind, Bo', 1, '')");
  db.run("INSERT INTO enrolment(class_id, student_id) VALUES('pc', 'ps')");
}

describe('createClass', () => {
  it('will not make a real class before she has confirmed', () => {
    expect(() => createClass(db, { name: 'P1', students: [], schoolOk: false }, now)).toThrow(
      'Check with your school first, and tick the box.',
    );
    expect(isSchoolOk(db)).toBe(false);
    createClass(db, { name: 'P1', students: [], schoolOk: true }, now);
    expect(isSchoolOk(db)).toBe(true);
    createClass(db, { name: 'P2', students: [], schoolOk: false }, now);
  });

  it('will not make two classes of one name', () => {
    make('Period 1');
    expect(() => make(' period  1 ')).toThrow('You already have a class with that name. Type another name.');
    addPracticeClass();
    expect(() => make('Practice 1')).toThrow(
      'The practice class already has a class with that name. Type another name, or remove the practice class in Settings.',
    );
  });

  it('will not make a class without a name, or a student without one', () => {
    expect(() => make('  ')).toThrow('Type a name for the class.');
    expect(() => db.transaction(() => createClass(db, { name: 'P1', students: [typed(' ')], schoolOk: true }, now))).toThrow(
      'Type a name for each student.',
    );
    expect(count('class')).toBe(0);
  });

  it('gives each student a code, and lists the roster by last name', () => {
    const id = make('P1', 'Cy Zhou', 'Ana Ruiz', 'Bo Évans', 'Ana Ruiz');
    const { info, students, former } = getClass(db, id);
    expect(info).toMatchObject({ name: 'P1', practice: false, students: 4 });
    expect(students.map((s) => s.sortName)).toEqual(['Évans, Bo', 'Ruiz, Ana', 'Ruiz, Ana', 'Zhou, Cy']);
    expect(new Set(students.map((s) => s.code)).size).toBe(4);
    expect(students[0]).toMatchObject({ seat: null, lastNoteDay: null, practice: false, preferredName: '' });
    expect(former).toEqual([]);
  });
});

describe('leaving and coming back', () => {
  it('keeps what a student did when they leave, and when they come back', () => {
    const classId = make('P1', 'Ana Ruiz', 'Bo Lind');
    const ana = idOf('Ana Ruiz');
    addNoteAndSample(ana);
    db.run('INSERT INTO seat(class_id, student_id, row, col) VALUES(?, ?, 0, 0)', [classId, ana]);
    db.run('INSERT INTO group_member(class_id, student_id, group_no) VALUES(?, ?, 1)', [classId, ana]);
    db.run('INSERT INTO picked(class_id, student_id, position) VALUES(?, ?, 0)', [classId, ana]);

    remove(classId, ana);
    expect(roster(classId)).not.toContain('Ana Ruiz');
    expect(getClass(db, classId).former.map((s) => s.name)).toEqual(['Ana Ruiz']);
    expect(getClass(db, classId).info.students).toBe(1);
    expect(count('note')).toBe(1);
    // Her seat is free for someone else.
    expect([count('seat'), count('group_member'), count('picked')]).toEqual([0, 0, 0]);

    add(classId, { ...typed('Ana Ruiz'), studentId: ana });
    expect(roster(classId)).toContain('Ana Ruiz');
    expect(getClass(db, classId).former).toEqual([]);
    expect(count('student')).toBe(2);
  });

  it('enrols a student she already has rather than making a new one', () => {
    const first = make('P1', 'Ana Ruiz');
    const second = make('P2');
    add(second, { ...typed('Ana Ruiz'), studentId: idOf('Ana Ruiz') });
    expect(count('student')).toBe(1);
    expect([roster(first), roster(second)]).toEqual([['Ana Ruiz'], ['Ana Ruiz']]);
  });

  it('never mixes practice students with hers', () => {
    const real = make('P1', 'Ana Ruiz');
    addPracticeClass();
    const mixed = 'Practice students and your own students cannot be in the same class.';
    expect(() => add(real, { ...typed('Bo Lind'), studentId: 'ps' })).toThrow(mixed);
    expect(() => add('pc', { ...typed('Ana Ruiz'), studentId: idOf('Ana Ruiz') })).toThrow(mixed);
    expect(() => add(real, { ...typed('Who'), studentId: 'gone' })).toThrow('That student is not there any more.');
    add('pc', typed('Di Ng'));
    expect(getClass(db, 'pc').students.map((s) => s.practice)).toEqual([true, true]);
  });
});

describe('deleting', () => {
  it('deletes only students who are in no other class', () => {
    const first = make('P1', 'In Both', 'Only Here', 'Left Here');
    const second = make('P2', 'Left There');
    add(second, { ...typed('In Both'), studentId: idOf('In Both') });
    add(first, { ...typed('Left There'), studentId: idOf('Left There') });
    remove(first, idOf('Left Here'));
    // One who left the other class is still in it.
    remove(second, idOf('Left There'));
    addNoteAndSample(idOf('Only Here'), 'only');
    addNoteAndSample(idOf('In Both'), 'both');

    const result = db.transaction(() => deleteClass(db, first));
    expect(studentNames()).toEqual(['In Both', 'Left There']);
    expect(result).toEqual({ sampleIds: ['only'] });
    expect(count('note')).toBe(1);
    expect(count('class')).toBe(1);
  });

  it('takes everything about a student, their tasks and unfinished edits too', () => {
    const classId = make('P1', 'Ana Ruiz', 'Bo Lind');
    const [ana, bo] = [idOf('Ana Ruiz'), idOf('Bo Lind')];
    addNoteAndSample(ana);
    addTask(db, { title: 'Call back', link: { kind: 'student', id: ana } }, now);
    keepDraft(db, `conference:${ana}`, 'x', now);
    keepDraft(db, `conference:${bo}`, 'y', now);

    expect(db.transaction(() => deleteStudent(db, ana))).toEqual({ sampleIds: ['sm'] });
    expect(roster(classId)).toEqual(['Bo Lind']);
    expect([count('note'), count('sample'), count('task')]).toEqual([0, 0, 0]);
    expect(readDraft(db, `conference:${ana}`)).toBeNull();
    expect(readDraft(db, `conference:${bo}`)).not.toBeNull();
  });
});

describe('the practice classes, deleted one by one', () => {
  const load = () =>
    db.transaction(() =>
      loadPractice(db, practiceClasses, planSamples(practiceClasses, (png) => png), '2027-01-08', now),
    );

  it('leave nothing of the practice behind, so that they can be loaded again', () => {
    load();
    for (const { id } of db.all<{ id: string }>('SELECT id FROM class')) db.transaction(() => deleteClass(db, id));
    expect(hasPractice(db)).toBe(false);
    expect([count('assignment'), count('score'), count('sample')]).toEqual([0, 0, 0]);
    load();
    expect(count('class')).toBe(practiceClasses.length);
  });

  it('do not take a real assignment that no class has', () => {
    const id = make('P1');
    db.run("INSERT INTO assignment(id, title, day, created_at) VALUES('a', 'Mine', '2027-01-05', '')");
    db.run("INSERT INTO assignment_class(assignment_id, class_id) VALUES('a', ?)", [id]);
    db.transaction(() => deleteClass(db, id));
    expect(count('assignment')).toBe(1);
  });
});

describe('what is typed and not saved', () => {
  const draft = { name: 'P1', form: { pasted: 'Ana Ruiz', edits: { 'Ana Ruiz#0': { name: 'Anna Ruiz' } } } };
  const keep = (classId: string | null, value: typeof draft | null = draft) => setRosterDraft(db, classId, value, now);

  it('is kept for the new class and for each class, and dropped when asked', () => {
    const id = make('P2');
    keep(null);
    keep(id);
    expect(getRosterDraft(db, null)).toEqual(draft);
    expect(getRosterDraft(db, id)).toEqual(draft);
    keep(null, null);
    expect(getRosterDraft(db, null)).toBeNull();
    expect(getRosterDraft(db, id)).toEqual(draft);
  });

  it('goes once the new class is saved, and with a deleted class', () => {
    keep(null);
    const id = make('P1');
    expect(getRosterDraft(db, null)).toBeNull();
    keep(id);
    db.transaction(() => deleteClass(db, id));
    expect(readDraft(db, `roster:${id}`)).toBeNull();
    keep(id);
    expect(readDraft(db, `roster:${id}`)).toBeNull();
  });

  it('can all be cleared at once, and nothing else with it', () => {
    keep(null);
    keep(make('P2'));
    keepDraft(db, 'lab:new', 'x', now);
    dropRosterDrafts(db);
    expect(count('draft')).toBe(1);
  });

  it('is nothing if it no longer has the right shape', () => {
    keepDraft(db, 'roster:new', 'not json', now);
    expect(getRosterDraft(db, null)).toBeNull();
  });
});

describe('names', () => {
  it('renames a class, but not to the name of another', () => {
    const id = make('P1');
    make('P2');
    renameClass(db, id, ' P1 ');
    renameClass(db, id, 'p1');
    expect(getClass(db, id).info.name).toBe('p1');
    expect(() => renameClass(db, id, 'P2')).toThrow('You already have a class with that name.');
  });

  it('lists students with their current classes, and reads and changes one', () => {
    const first = make('P1', 'Ana Ruiz');
    const second = make('P2');
    const ana = idOf('Ana Ruiz');
    add(second, { ...typed('Ana Ruiz'), studentId: ana });
    remove(second, ana);
    expect(listStudents(db)).toMatchObject([{ id: ana, name: 'Ana Ruiz', classNames: ['P1'], practice: false }]);

    updateStudent(db, { id: ana, name: ' Ana Ruíz ', sortName: '', preferredName: ' Annie ', pronunciation: 'AH-nah' });
    expect(getStudent(db, ana)).toMatchObject({
      name: 'Ana Ruíz', sortName: 'Ruíz, Ana', preferredName: 'Annie', pronunciation: 'AH-nah',
      classes: [{ id: first, name: 'P1' }],
    });
    expect(() => updateStudent(db, { id: ana, name: ' ', sortName: '', preferredName: '', pronunciation: '' })).toThrow(
      'Type a name for each student.',
    );
  });

  it('says what to do about a class or student that is gone', () => {
    expect(() => getClass(db, 'gone')).toThrow('That class is not there any more. Go back to Classes.');
    expect(() => getStudent(db, 'gone')).toThrow('That student is not there any more. Go back to Classes.');
  });
});

describe('seating', () => {
  let id: string;
  beforeEach(() => {
    id = make('P1', 'Ana Ruiz', 'Bo Lind', 'Cy Zhou');
  });
  const seats = () =>
    Object.fromEntries(
      getClass(db, id).students.flatMap((s) => (s.seat ? [[s.name, `${s.seat.row},${s.seat.col}`]] : [])),
    );
  const sit = (name: string, row: number, col: number) =>
    db.transaction(() => setSeat(db, id, idOf(name), { row, col }));

  it('changes two seated students over', () => {
    sit('Ana Ruiz', 0, 0);
    sit('Bo Lind', 1, 2);
    sit('Ana Ruiz', 1, 2);
    expect(seats()).toEqual({ 'Ana Ruiz': '1,2', 'Bo Lind': '0,0' });
    expect(count('seat')).toBe(2);
  });

  it('sends the one in the seat to the list when the other came from there', () => {
    sit('Ana Ruiz', 0, 0);
    sit('Bo Lind', 0, 0);
    expect(seats()).toEqual({ 'Bo Lind': '0,0' });
  });

  it('leaves a student who is put where they are, and unseats with null', () => {
    sit('Ana Ruiz', 0, 0);
    sit('Ana Ruiz', 0, 0);
    expect(seats()).toEqual({ 'Ana Ruiz': '0,0' });
    db.transaction(() => setSeat(db, id, idOf('Ana Ruiz'), null));
    expect(seats()).toEqual({});
  });

  it('unseats only those outside a smaller grid', () => {
    sit('Ana Ruiz', 0, 0);
    sit('Bo Lind', 2, 0);
    sit('Cy Zhou', 0, 3);
    db.transaction(() => setGrid(db, id, 2, 3));
    expect(getClass(db, id).info).toMatchObject({ seatRows: 2, seatCols: 3 });
    expect(seats()).toEqual({ 'Ana Ruiz': '0,0' });
  });

  it('refuses a grid that is not 1 to 12 each way, and a seat outside the grid', () => {
    for (const [rows, cols] of [[0, 6], [6, 13], [1.5, 6]] as const) {
      expect(() => setGrid(db, id, rows, cols)).toThrow('A seating chart has 1 to 12 rows and seats in a row.');
    }
    db.transaction(() => setGrid(db, id, 2, 2));
    for (const [row, col] of [[2, 0], [0, 2], [-1, 0]] as const) {
      expect(() => sit('Ana Ruiz', row, col)).toThrow('That seat is not in the seating chart.');
    }
    expect(seats()).toEqual({});
  });

  it('frees the seat of a student who leaves, and seats only those in the class now', () => {
    sit('Ana Ruiz', 0, 0);
    const ana = idOf('Ana Ruiz');
    remove(id, ana);
    expect(count('seat')).toBe(0);
    expect(() => setSeat(db, id, ana, { row: 0, col: 0 })).toThrow('That student is not in this class now.');
    expect(() => setSeat(db, 'gone', ana, null)).toThrow('That class is not there any more.');
  });
});

describe('codeListDoc', () => {
  it('prints current names beside codes, and says when they are made up', () => {
    const id = make('P1', 'Ana <Ruiz>', 'Bo Lind');
    remove(id, idOf('Bo Lind'));
    const doc = codeListDoc(getClass(db, id));
    expect(doc.title).toBe('Code list, P1');
    expect(doc.body.text).toContain('Ana &lt;Ruiz&gt;');
    expect(doc.body.text).toContain(getClass(db, id).students[0]!.code);
    expect(doc.body.text).not.toContain('Bo Lind');
    expect(doc.body.text).not.toContain('made up');
    addPracticeClass();
    expect(codeListDoc(getClass(db, 'pc')).body.text).toContain('Practice class: these students are made up.');
  });
});
