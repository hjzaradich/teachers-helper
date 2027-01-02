import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { createClass, deleteStudent } from './classes';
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
  setNoteDraft,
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
