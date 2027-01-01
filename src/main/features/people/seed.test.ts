import { beforeEach, describe, expect, it } from 'vitest';
import { starterComments, starterRubrics } from '../../content';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { copyRubric, isUnseeded, newStudentCode, seedStarters } from './seed';

const now = new Date('2027-01-08T15:00:00Z');
let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

const count = (sql: string) => db.get<{ n: number }>(sql)!.n;

describe('seedStarters', () => {
  it('adds the tags, the rubric templates and the comment bank as drafts, once', () => {
    expect(seedStarters(db, now)).toBe(true);
    expect(db.all('SELECT name, tone FROM tag ORDER BY position')).toEqual([
      { name: 'Lab skills', tone: 'neutral' },
      { name: 'Participation', tone: 'neutral' },
      { name: 'Praise', tone: 'positive' },
      { name: 'Concern', tone: 'corrective' },
    ]);
    expect(count('SELECT count(*) n FROM rubric WHERE draft = 1 AND assignment_id IS NULL')).toBe(starterRubrics.length);
    expect(count('SELECT count(*) n FROM comment WHERE draft = 1')).toBe(starterComments.length);
    expect(db.get('SELECT 1 FROM starter_seed WHERE key = ?', ['tag:Praise'])).toBeDefined();
    expect(db.get('SELECT 1 FROM starter_seed WHERE key = ?', ['rubric:lab-report'])).toBeDefined();
    const { kind, topic } = starterComments[0]!;
    expect(db.get('SELECT 1 FROM starter_seed WHERE key = ?', [`comment:${kind}:${topic}`])).toBeDefined();

    expect(seedStarters(db, now)).toBe(false);
    expect(count('SELECT count(*) n FROM comment')).toBe(starterComments.length);
    expect(count('SELECT count(*) n FROM tag')).toBe(4);
  });

  it('has something to add only until it has run', () => {
    expect(isUnseeded(db)).toBe(true);
    seedStarters(db, now);
    expect(isUnseeded(db)).toBe(false);
    db.run("DELETE FROM starter_seed WHERE key = 'tag:Praise'");
    expect(isUnseeded(db)).toBe(true);
  });

  it('does not bring back a comment she deleted', () => {
    seedStarters(db, now);
    db.run("DELETE FROM comment WHERE topic = 'Graph'");
    seedStarters(db, now);
    expect(count("SELECT count(*) n FROM comment WHERE topic = 'Graph'")).toBe(0);
  });

  it('leaves a tag of hers that has the same name', () => {
    db.run("INSERT INTO tag(id, name, tone, position) VALUES('mine', 'praise', 'neutral', 0)");
    seedStarters(db, now);
    expect(count('SELECT count(*) n FROM tag')).toBe(4);
    expect(db.get("SELECT tone FROM tag WHERE id = 'mine'")).toEqual({ tone: 'neutral' });
  });
});

describe('copyRubric', () => {
  const shape = (rubricId: string) =>
    db.all(
      `SELECT criterion.name, criterion.weight, criterion.position, level.points, level.description
       FROM criterion JOIN level ON level.criterion_id = criterion.id
       WHERE criterion.rubric_id = ? ORDER BY criterion.position, level.points DESC`,
      [rubricId],
    );

  it('gives an assignment its own copy, which editing the template does not change', () => {
    seedStarters(db, now);
    db.run("INSERT INTO assignment(id, title, day, created_at) VALUES('a', 'Lab', '2027-01-08', '')");
    const from = db.get<{ id: string }>("SELECT id FROM rubric WHERE starter_key = 'lab-report'")!.id;
    const copy = copyRubric(db, from, 'a', now);
    expect(copy).not.toBe(from);
    expect(db.get('SELECT starter_key, assignment_id, title, draft FROM rubric WHERE id = ?', [copy])).toEqual({
      starter_key: null,
      assignment_id: 'a',
      title: 'Lab report',
      draft: 1,
    });
    const before = shape(copy);
    expect(before).toEqual(shape(from));
    expect(before.length).toBeGreaterThan(0);
    db.run("UPDATE level SET description = 'changed' WHERE criterion_id IN (SELECT id FROM criterion WHERE rubric_id = ?)", [from]);
    expect(shape(copy)).toEqual(before);
  });

  it('says so when the template is gone', () => {
    expect(() => copyRubric(db, 'gone', 'a', now)).toThrow('That rubric is no longer there.');
  });
});

describe('newStudentCode', () => {
  it('is four characters that cannot be mistaken for others', () => {
    for (let i = 0; i < 200; i++) expect(newStudentCode(db)).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}$/);
  });

  it('is not one that is taken', () => {
    let calls = 0;
    const taken = { get: () => (++calls < 4 ? {} : undefined) } as unknown as Db;
    newStudentCode(taken);
    expect(calls).toBe(4);
  });

  it('gives up when no code seems to be free', () => {
    const full = { get: () => ({}) } as unknown as Db;
    expect(() => newStudentCode(full)).toThrow('No student code is free.');
  });
});
