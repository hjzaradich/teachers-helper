import { beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { seedStarters } from '../people/seed';
import {
  acceptComment,
  commentFromUse,
  commentInputSchema,
  deleteComment,
  fromUseSchema,
  listComments,
  saveComment,
} from './comments';

const now = new Date('2027-01-08T15:00:00Z');
const entry = { id: null, kind: 'praise' as const, topic: 'Graph', text: 'Clear graph.', unit: '' };
let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

const addStudent = (id: string, name: string, classId: string, preferred = '', left: string | null = null) => {
  db.run('INSERT INTO student(id, code, name, sort_name, preferred_name, created_at) VALUES(?, ?, ?, ?, ?, ?)', [
    id, id, name, name, preferred, '',
  ]);
  db.run('INSERT INTO enrolment(class_id, student_id, left_on) VALUES(?, ?, ?)', [classId, id, left]);
};

/** A comment given to Maximilian on an assignment of class c1. */
function use(text: string): string {
  db.run("INSERT INTO class(id, name, position, created_at) VALUES('c1', 'One', 0, ''), ('c2', 'Two', 1, '')");
  addStudent('s1', 'Maximilian Ott', 'c1', 'Max');
  addStudent('s2', 'Ana Lopez', 'c1', '', '2027-01-02');
  addStudent('s3', 'Bo Chen', 'c2');
  db.run("INSERT INTO assignment(id, title, day, created_at) VALUES('a1', 'Poster', '2027-01-08', '')");
  db.run("INSERT INTO assignment_class(assignment_id, class_id) VALUES('a1', 'c1')");
  db.run("INSERT INTO comment_use(id, student_id, assignment_id, text, at) VALUES('u1', 's1', 'a1', ?, '')", [text]);
  return 'u1';
}
const given = () => db.get('SELECT comment_id, kind, topic, text FROM comment_use');
const save = (useId: string) => commentFromUse(db, { useId, kind: 'next-step', topic: ' Graph ' }, now);

describe('the comment bank', () => {
  it('lists by topic, and adds and changes entries, trimmed, with no need for {name}', () => {
    saveComment(db, { ...entry, topic: 'Units' }, now);
    const { id } = saveComment(db, { ...entry, text: ' Clear. ', unit: ' DNA ' }, now);
    expect(listComments(db).map((c) => c.topic)).toEqual(['Graph', 'Units']);
    expect(listComments(db)[0]).toEqual({ ...entry, id, text: 'Clear.', unit: 'DNA', draft: false });
    saveComment(db, { ...entry, id, text: 'Better.' }, now);
    expect(listComments(db)[0]).toMatchObject({ id, text: 'Better.' });
  });

  it('clears the draft mark of a starter on a save or an accept, and on accept changes nothing else', () => {
    seedStarters(db, now);
    const [first, second] = listComments(db);
    expect(first!.draft && second!.draft).toBe(true);
    acceptComment(db, first!.id);
    saveComment(db, { ...second!, text: 'Mine.' }, now);
    expect(listComments(db)[0]).toEqual({ ...first, draft: false });
    expect(listComments(db)[1]).toMatchObject({ text: 'Mine.', draft: false });
    expect(() => acceptComment(db, 'gone')).toThrow('That comment is no longer there.');
  });

  it('refuses a new topic with the name of any student, and lets one that is there already stay', () => {
    saveComment(db, { ...entry, topic: 'Brown algae' }, now);
    const { id } = listComments(db)[0]!;
    db.run("INSERT INTO class(id, name, position, created_at) VALUES('c1', 'One', 0, '')");
    addStudent('s1', 'Ana Brown', 'c1', '', '2027-01-02');
    for (const topic of ['Brown units', 'As Ana did', 'ana brown']) {
      const message = 'The topic holds a student’s name. Write a topic without it.';
      expect(() => saveComment(db, { ...entry, topic }, now)).toThrow(message);
      expect(() => saveComment(db, { ...entry, id, topic }, now)).toThrow(message);
    }
    saveComment(db, { ...entry, id, topic: 'Brown algae', text: 'Better.' }, now);
    expect(listComments(db)).toMatchObject([{ topic: 'Brown algae', text: 'Better.' }]);
  });

  it('refuses an empty topic or text, one that is gone, and a kind outside the three', () => {
    expect(() => saveComment(db, { ...entry, topic: '  ' }, now)).toThrow('Give the comment a topic.');
    expect(() => saveComment(db, { ...entry, text: '' }, now)).toThrow('Write the comment.');
    expect(() => saveComment(db, { ...entry, id: 'gone' }, now)).toThrow('That comment is no longer there.');
    expect(commentInputSchema.safeParse({ ...entry, kind: 'insult' }).success).toBe(false);
    expect(fromUseSchema.safeParse({ useId: 'u', kind: 'insult', topic: 'x' }).success).toBe(false);
  });

  it('changes no comment already given when an entry is edited or deleted', () => {
    use('Clear graph.');
    const { id } = saveComment(db, entry, now);
    db.run("UPDATE comment_use SET comment_id = ?, kind = 'praise', topic = 'Graph'", [id]);
    saveComment(db, { ...entry, id, topic: 'Units', text: 'Other.' }, now);
    expect(given()).toEqual({ comment_id: id, kind: 'praise', topic: 'Graph', text: 'Clear graph.' });
    deleteComment(db, id);
    expect(listComments(db)).toEqual([]);
    expect(given()).toEqual({ comment_id: null, kind: 'praise', topic: 'Graph', text: 'Clear graph.' });
  });
});

describe('saving a given comment to the bank', () => {
  it('takes the student’s name out, and counts the comment as one from the new entry, in the same words', () => {
    const { id } = save(use('Max, label your axes. Bo is not in this class.'));
    expect(listComments(db)).toEqual([
      { id, kind: 'next-step', topic: 'Graph', text: '{name}, label your axes. Bo is not in this class.', unit: '', draft: false },
    ]);
    expect(given()).toEqual({
      comment_id: id,
      kind: 'next-step',
      topic: 'Graph',
      text: 'Max, label your axes. Bo is not in this class.',
    });
  });

  it('refuses another name from the class, also of one who left, and says which', () => {
    const useId = use('Max, ask Ana.');
    expect(() => save(useId)).toThrow('This comment also names Ana. Take the name out first.');
    expect(listComments(db)).toEqual([]);
    expect(given()).toMatchObject({ comment_id: null, kind: null, topic: null });
  });

  it('refuses a topic that holds the name of the student or of a classmate, without saying it', () => {
    const useId = use('Label your axes.');
    const topics = ['Max and units', 'Maximilian Ott', 'Ott units', 'As Ana did', 'Lopez method'];
    for (const topic of topics) {
      expect(() => commentFromUse(db, { useId, kind: 'praise', topic }, now)).toThrow(
        'The topic holds a student’s name. Write a topic without it.',
      );
    }
    expect(listComments(db)).toEqual([]);
    commentFromUse(db, { useId, kind: 'praise', topic: 'Maximum and minimum' }, now);
    expect(listComments(db)).toHaveLength(1);
  });

  it('refuses the name of a student of another class in the topic', () => {
    const useId = use('Label your axes.');
    expect(() => commentFromUse(db, { useId, kind: 'praise', topic: 'Chen units' }, now)).toThrow('The topic holds a student’s name.');
  });

  it('refuses a comment that is gone', () => {
    expect(() => save('gone')).toThrow('That comment is no longer there.');
  });
});
