import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteFilter } from '../../../shared/contract/people';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { createClass, deleteStudent, removeStudent } from './classes';
import {
  addContact,
  addNote,
  deleteContact,
  deleteNote,
  deleteTag,
  getNoteDraft,
  JustDeleted,
  listTags,
  saveContact,
  saveTag,
  searchNotes,
  setNoteDraft,
  getUnnoticedDays,
  setUnnoticedDays,
  unnoticed,
  updateNote,
} from './notes';
import { seedStarters } from './seed';
import { timeline } from './timeline';

const now = new Date('2027-01-08T15:00:00');
const later = new Date('2027-01-12T09:00:00');
let db: Db;
let ana: string;
let praise: string;

beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  db.transaction(() => seedStarters(db, now));
  db.transaction(() =>
    createClass(db, { name: 'P1', students: [{ name: 'Ana Ruiz', sortName: 'Ruiz, Ana' }], schoolOk: true }, now),
  );
  ana = db.get<{ id: string }>('SELECT id FROM student')!.id;
  praise = db.get<{ id: string }>("SELECT id FROM tag WHERE name = 'Praise'")!.id;
});

const notes = () => timeline(db, ana).flatMap((e) => (e.kind === 'note' ? [e.note] : []));
const contacts = () => timeline(db, ana).flatMap((e) => (e.kind === 'contact' ? [e.contact] : []));
const write = (text: string, tagId: string | null = null, when = now) =>
  addNote(db, { studentId: ana, tagId, text, source: 'page' }, when);
const call = { studentId: '', method: 'phone' as const, topic: 'Lab safety', outcome: 'Agreed', day: '' };

describe('notes', () => {
  it('keeps the day, time, tag and source', () => {
    const note = write('  Explained osmosis ', praise);
    expect(note).toMatchObject({
      studentId: ana, text: 'Explained osmosis', day: '2027-01-08', at: now.toISOString(), source: 'page',
      tag: { id: praise, name: 'Praise', tone: 'positive' },
    });
    expect(notes()).toEqual([note]);
  });

  it('keeps a note when its tag is deleted', () => {
    write('Explained osmosis', praise);
    deleteTag(db, praise);
    expect(notes()[0]).toMatchObject({ text: 'Explained osmosis', tag: null });
  });

  it('leaves out a tag that is gone', () => {
    expect(write('Hi', 'no-such-tag').tag).toBeNull();
  });

  it('refuses an empty note and one over 5,000 characters', () => {
    expect(() => write('   ')).toThrow('Type the note first.');
    expect(() => write('a'.repeat(5001))).toThrow('That note is too long. Keep it to 5,000 characters.');
    expect(write('😀'.repeat(5000)).text).toHaveLength(10_000);
    const { id } = write('Short');
    expect(() => updateNote(db, { id, tagId: null, text: 'a'.repeat(5001) })).toThrow('too long');
    expect(() => updateNote(db, { id, tagId: null, text: ' ' })).toThrow('Type the note first.');
  });

  it('refuses a student or a note that is not there', () => {
    expect(() => addNote(db, { studentId: 'nobody', tagId: null, text: 'Hi', source: 'page' }, now)).toThrow(
      'That student is not there any more.',
    );
    expect(() => updateNote(db, { id: 'none', tagId: null, text: 'Hi' })).toThrow('That note is not there any more.');
  });

  it('changes the text and tag, and not the day', () => {
    const { id } = write('Explained osmosis');
    updateNote(db, { id, tagId: praise, text: 'Explained diffusion' });
    expect(notes()[0]).toMatchObject({ text: 'Explained diffusion', day: '2027-01-08', tag: { name: 'Praise' } });
  });
});

describe('the draft of a note', () => {
  it('is kept with its tag until it is emptied', () => {
    setNoteDraft(db, { studentId: ana, text: 'Half a', tagId: praise });
    expect(getNoteDraft(db, ana)).toEqual({ text: 'Half a', tagId: praise });
    setNoteDraft(db, { studentId: ana, text: '', tagId: null });
    expect(getNoteDraft(db, ana)).toBeNull();
  });

  it('keeps a tag that was chosen before any text', () => {
    setNoteDraft(db, { studentId: ana, text: '', tagId: praise });
    expect(getNoteDraft(db, ana)).toEqual({ text: '', tagId: praise });
  });

  it('loses only the tag when the tag goes, and goes with its student', () => {
    setNoteDraft(db, { studentId: ana, text: 'Half a', tagId: praise });
    deleteTag(db, praise);
    expect(getNoteDraft(db, ana)).toEqual({ text: 'Half a', tagId: null });
    deleteStudent(db, ana);
    setNoteDraft(db, { studentId: ana, text: 'Too late', tagId: null });
    expect(db.all('SELECT * FROM note_draft')).toEqual([]);
  });
});

describe('tags', () => {
  it('adds and renames, in her order', () => {
    const { id } = saveTag(db, { id: null, name: ' Curiosity ', tone: 'positive' });
    saveTag(db, { id, name: 'Questions', tone: 'neutral' });
    expect(listTags(db).map((t) => t.name)).toEqual(['Lab skills', 'Participation', 'Praise', 'Concern', 'Questions']);
    expect(listTags(db).at(-1)).toEqual({ id, name: 'Questions', tone: 'neutral' });
  });

  it('refuses no name, a name that is taken, and the name contact', () => {
    const save = (name: string) => () => saveTag(db, { id: null, name, tone: 'neutral' });
    expect(save(' ')).toThrow('Type a name for the tag.');
    expect(save('praise')).toThrow('You already have a tag with that name. Type another name.');
    expect(save(' Contact ')).toThrow('A tag cannot be called “contact”. Type another name.');
    expect(() => saveTag(db, { id: praise, name: 'Praise', tone: 'neutral' })).not.toThrow();
  });
});

describe('family contacts', () => {
  it('is dated today unless she gives a day', () => {
    addContact(db, { ...call, studentId: ana }, now);
    addContact(db, { ...call, studentId: ana, day: '2027-01-05', method: null, outcome: '' }, now);
    expect(contacts().map((c) => [c.day, c.method, c.outcome])).toEqual([
      ['2027-01-08', 'phone', 'Agreed'],
      ['2027-01-05', null, ''],
    ]);
  });

  it('refuses no topic, a day that does not exist and too much text', () => {
    const add = (change: object) => () => addContact(db, { ...call, studentId: ana, ...change }, now);
    expect(add({ topic: ' ' })).toThrow('Say what it was about.');
    expect(add({ day: '2027-02-30' })).toThrow('That day is not a real date.');
    expect(add({ day: '0027-02-01' })).toThrow('Type the year with four digits.');
    expect(add({ topic: 'a'.repeat(201) })).toThrow('Keep what it was about to 200 characters.');
    expect(add({ outcome: 'a'.repeat(5001) })).toThrow('Keep the outcome to 5,000 characters.');
  });

  it('is changed by its id, and keeps its day if none is given', () => {
    const { id } = saveContact(db, { ...call, id: null, studentId: ana, day: '2027-01-05' }, now);
    saveContact(db, { ...call, id, studentId: ana, topic: 'Homework', method: 'email' }, later);
    expect(contacts()).toMatchObject([{ id, topic: 'Homework', method: 'email', day: '2027-01-05', at: now.toISOString() }]);
    expect(() => saveContact(db, { ...call, id: 'none', studentId: ana }, now)).toThrow(
      'That contact is not there any more.',
    );
  });
});

describe('undo', () => {
  let held: JustDeleted;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    held = new JustDeleted();
  });
  afterEach(() => void vi.useRealTimers());

  const remove = (id: string) => held.keep(id, deleteNote(db, id));

  it('brings a note back with the same id, day, time and tag', () => {
    const note = write('Explained osmosis', praise);
    remove(note.id);
    expect(notes()).toEqual([]);
    vi.advanceTimersByTime(4999);
    held.take(note.id)!.restore(db);
    expect(notes()).toEqual([note]);
    expect(held.take(note.id)).toBeUndefined();
  });

  it('brings a note back without a tag that has gone meanwhile', () => {
    const note = write('Explained osmosis', praise);
    remove(note.id);
    deleteTag(db, praise);
    held.take(note.id)!.restore(db);
    expect(notes()).toEqual([{ ...note, tag: null }]);
  });

  it('brings a contact back as it was', () => {
    const contact = addContact(db, { ...call, studentId: ana }, now);
    held.keep(contact.id, deleteContact(db, contact.id));
    expect(contacts()).toEqual([]);
    held.take(contact.id)!.restore(db);
    expect(contacts()).toEqual([contact]);
  });

  it('forgets after five seconds, when cleared, and with the student', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((text) => write(text).id);
    remove(a!);
    vi.advanceTimersByTime(5000);
    expect(held.take(a!)).toBeUndefined();
    remove(b!);
    held.clear();
    expect(held.take(b!)).toBeUndefined();
    remove(c!);
    held.keepOnly((studentId) => studentId !== ana);
    expect(held.take(c!)).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('holds nothing for what was not there', () => {
    expect(deleteNote(db, 'none')).toBeUndefined();
    expect(deleteContact(db, 'none')).toBeUndefined();
    held.keep('none', undefined);
    expect(held.take('none')).toBeUndefined();
  });
});

describe('finding notes', () => {
  const classId = () => db.get<{ id: string }>('SELECT id FROM class')!.id;
  const tagOf = (name: string) => db.get<{ id: string }>('SELECT id FROM tag WHERE name = ?', [name])!.id;
  const find = (filter: Partial<NoteFilter> = {}) =>
    searchNotes(db, { text: '', tagId: null, classId: null, from: null, to: null, ...filter });
  const search = (filter: Partial<NoteFilter> = {}) => find(filter).notes;
  const texts = (filter: Partial<NoteFilter> = {}) => search(filter).map((n) => n.text);
  const add = (text: string, day = '2026-10-05', tagId: string | null = null, studentId = ana) =>
    db.transaction(() =>
      addNote(db, { studentId, tagId, text, source: 'page' }, new Date(`${day}T10:00:00`)),
    );

  it('finds Lab skills notes with "safety" since October 1', () => {
    const lab = tagOf('Lab skills');
    add('Checked safety goggles for the table', '2026-10-01', lab);
    add('Safety talk before the lab', '2026-09-30', lab);
    add('Safety first, said well', '2026-10-02', praise);
    add('Cleaned the bench', '2026-10-03', lab);
    expect(search({ text: 'SAFETY', tagId: lab, from: '2026-10-01' }).map((n) => n.text)).toEqual([
      'Checked safety goggles for the table',
    ]);
  });

  it('matches the name a student goes by', () => {
    db.run("UPDATE student SET preferred_name = 'Annie'");
    add('Asked well');
    expect(texts({ text: 'annie asked' })).toEqual(['Asked well']);
    expect(search({ text: 'annie' })[0]!.studentName).toBe('Ana Ruiz');
  });

  it('wants every word, in the note or the name, whatever the accents and capitals', () => {
    add('Présented the café model');
    expect(texts({ text: 'cafe RUIZ presented' })).toHaveLength(1);
    expect(texts({ text: 'cafe bo' })).toHaveLength(0);
    expect(search({ text: 'ana' })[0]).toMatchObject({ studentId: ana, studentName: 'Ana Ruiz', tag: null });
  });

  it('treats % and _ as themselves', () => {
    add('got 50% done');
    add('got 50 done');
    add('file_a');
    add('filesa');
    expect(search({ text: '50%' })).toHaveLength(1);
    expect(texts({ text: 'e_a' })).toEqual(['file_a']);
  });

  it('keeps to the days from and to, both included, newest first', () => {
    for (const day of ['2026-10-03', '2026-10-01', '2026-10-04', '2026-10-02']) add(day, day);
    expect(texts({ from: '2026-10-02', to: '2026-10-03' })).toEqual(['2026-10-03', '2026-10-02']);
  });

  it('finds the notes of those who left a class, also by that class', () => {
    add('Left later');
    db.transaction(() => removeStudent(db, classId(), ana, now));
    db.transaction(() =>
      createClass(db, { name: 'P2', students: [{ name: 'Bo Lind', sortName: 'Lind, Bo' }], schoolOk: true }, now),
    );
    const bo = db.get<{ id: string }>("SELECT id FROM student WHERE name = 'Bo Lind'")!.id;
    add('Elsewhere', '2026-10-05', null, bo);
    const first = db.get<{ id: string }>("SELECT id FROM class WHERE name = 'P1'")!.id;
    expect(texts({ classId: first })).toEqual(['Left later']);
    expect(texts()).toHaveLength(2);
  });

  it('shows the newest 200 and says that there are more', () => {
    for (let i = 0; i < 200; i++) add(`n${i}`);
    expect(find()).toMatchObject({ more: false });
    add('oldest', '2026-09-01');
    const found = find();
    expect(found.notes).toHaveLength(200);
    expect(found.more).toBe(true);
    expect(found.notes.map((n) => n.text)).not.toContain('oldest');
    expect(find({ text: 'n' }).notes).toHaveLength(200);
    expect(find({ text: 'oldest' })).toMatchObject({ more: false, notes: [{ text: 'oldest' }] });
  });

  // Takes well under 100 ms; the limit here is wide so that a slow machine does not fail it.
  it('searches 10,000 notes quickly', () => {
    db.transaction(() => {
      for (let i = 0; i < 10_000; i++) {
        db.run("INSERT INTO note(id, student_id, text, source, day, at) VALUES(?, ?, ?, 'page', '2026-10-05', '')", [
          `id${i}`, ana, `Explained the diffusion experiment to the group, number ${i}`,
        ]);
      }
    });
    const started = performance.now();
    expect(search({ text: 'diffusion 9999' })).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('who has had no note', () => {
  let classId: string;
  const idOf = (name: string) => db.get<{ id: string }>('SELECT id FROM student WHERE name = ?', [name])!.id;
  const noted = (name: string, day: string) =>
    db.transaction(() =>
      addNote(db, { studentId: idOf(name), tagId: null, text: 'Seen', source: 'page' }, new Date(`${day}T23:30:00`)),
    );
  const listed = (today: string) => unnoticed(db, classId, today).map((u) => [u.student.name, u.lastNoteDay]);

  beforeEach(() => {
    const names = ['Day 21', 'Day 22', 'Long Ago', 'None Ever', 'Has Left'];
    classId = db.transaction(() =>
      createClass(db, { name: 'P2', students: names.map((name) => ({ name, sortName: name })), schoolOk: true }, now),
    ).id;
    noted('Day 21', '2027-01-08');
    noted('Day 22', '2027-01-07');
    noted('Long Ago', '2026-09-01');
    noted('Long Ago', '2026-11-02');
    db.transaction(() => removeStudent(db, classId, idOf('Has Left'), now));
  });

  it('lists the longest gap first, and a note 21 days old still counts', () => {
    expect(listed('2027-01-29')).toEqual([
      ['None Ever', null],
      ['Long Ago', '2026-11-02'],
      ['Day 22', '2027-01-07'],
    ]);
  });

  it('counts the number of days she chose, from 1 to 120', () => {
    expect(getUnnoticedDays(db)).toBe(21);
    setUnnoticedDays(db, 120);
    expect(listed('2027-01-29')).toEqual([['None Ever', null]]);
    setUnnoticedDays(db, 1);
    expect(getUnnoticedDays(db)).toBe(1);
    expect(listed('2027-01-08').map(([name]) => name)).toEqual(['None Ever', 'Long Ago']);
    for (const days of [0, 121, 2.5, Number.NaN]) {
      expect(() => setUnnoticedDays(db, days)).toThrow('Choose from 1 to 120 days.');
    }
    expect(getUnnoticedDays(db)).toBe(1);
  });

  it('refuses a class that is not there', () => {
    expect(() => unnoticed(db, 'none', '2027-01-29')).toThrow('That class is not there any more.');
  });
});
