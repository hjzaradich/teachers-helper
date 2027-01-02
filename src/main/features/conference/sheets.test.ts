import { beforeEach, describe, expect, it } from 'vitest';
import { draftSheet, type SheetContent } from '../../../shared/conference/draft';
import { practiceClasses } from '../../content/practice';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { isScoreFinal } from '../people/final';
import { addNote } from '../people/notes';
import { loadPractice, planSamples } from '../people/practice';
import { seedStarters } from '../people/seed';
import { approvedSheets, draftMissing, draftNew, evidenceFor, getSheet, isOutdated, listSheets, refreshSheet, saveSheet, setApproved } from './sheets';

const now = new Date('2027-01-08T15:00:00');
const later = new Date('2027-01-09T15:00:00');
let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  db.transaction(() => {
    seedStarters(db, now);
    loadPractice(db, practiceClasses, planSamples(practiceClasses, () => Buffer.from('jpeg')), '2027-01-08', now);
  });
});

const allStudents = () => db.all<{ id: string; name: string }>('SELECT id, name FROM student');
const idOf = (name: string) => db.get<{ id: string }>('SELECT id FROM student WHERE name = ?', [name])!.id;
const sheet = (id: string) => getSheet(db, id)!;
/** Has strengths, scores, samples and a goal. */
const FULL = 'Priya Raman';

describe('the evidence', () => {
  it('never holds a Concern note, for any student of the practice class', () => {
    let concerns = 0;
    for (const { id } of allStudents()) {
      const text = JSON.stringify(draftSheet(evidenceFor(db, id)));
      for (const note of db.all<{ text: string }>(
        "SELECT text FROM note JOIN tag ON tag.id = tag_id WHERE tone = 'corrective' AND student_id = ?",
        [id],
      )) {
        concerns++;
        expect(text).not.toContain(note.text);
      }
    }
    expect(concerns).toBeGreaterThan(0);
  });

  it('uses nothing from an assignment that is not final', () => {
    const before = draftSheet(evidenceFor(db, idOf(FULL)));
    expect(before.trend.length).toBeGreaterThan(0);
    expect(before.goal).not.toBeNull();
    db.run('UPDATE assignment_class SET final_at = NULL');
    for (const { id } of allStudents()) {
      const evidence = evidenceFor(db, id);
      expect(evidence.comments).toEqual([]);
      expect(draftSheet(evidence)).toMatchObject({ trend: [], missing: [], goal: null });
    }
  });

  it('uses nothing of work that was only begun, as by a student who left before it was final', () => {
    const student = idOf(FULL);
    db.run("UPDATE score SET status = 'open' WHERE student_id = ?", [student]);
    const { comments, results } = evidenceFor(db, student);
    expect({ comments, results }).toEqual({ comments: [], results: [] });
  });

  it('charts only what is scored and final, and lists what is missing by itself', () => {
    let missing = 0;
    for (const { id } of allStudents()) {
      const drafted = draftSheet(evidenceFor(db, id));
      const rows = db.all<{ id: string; title: string; status: string }>(
        'SELECT assignment.id, title, status FROM score JOIN assignment ON assignment.id = assignment_id WHERE student_id = ?',
        [id],
      );
      const final = (status: string) => rows.filter((row) => row.status === status && isScoreFinal(db, row.id, id)).map((row) => row.title);
      expect(drafted.trend.map(({ title }) => title).sort()).toEqual(final('scored').sort());
      expect(drafted.missing.map(({ title }) => title).sort()).toEqual(final('missing').sort());
      missing += drafted.missing.length;
    }
    expect(missing).toBeGreaterThan(0);
  });
});

describe('drafting', () => {
  it('makes a sheet once, and replaces it only when told to', () => {
    const id = idOf(FULL);
    expect(getSheet(db, id)).toBeNull();
    const first = draftNew(db, id, false, now);
    expect(first).toMatchObject({ student: { id, practice: true }, approvedAt: null, outdated: false });
    expect(first.available).toEqual({ trend: first.content.trend, missing: first.content.missing });

    saveSheet(db, id, { ...first.content, goal: { text: 'Mine', sources: [] } }, now);
    setApproved(db, id, true, now);
    expect(draftNew(db, id, false, later)).toMatchObject({ content: { goal: { text: 'Mine' } }, approvedAt: now.toISOString() });
    expect(draftNew(db, id, true, later)).toEqual(first);
  });

  it('is refused for a student who is not there', () => {
    expect(getSheet(db, 'nobody')).toBeNull();
    expect(() => draftNew(db, 'nobody', false, now)).toThrow('That student is not there any more.');
  });
});

describe('saving', () => {
  let id: string;
  let content: SheetContent;
  beforeEach(() => {
    id = idOf(FULL);
    ({ content } = draftNew(db, id, false, now));
    setApproved(db, id, true, now);
  });
  const save = (next: Partial<SheetContent>) => saveSheet(db, id, { ...content, ...next }, later);

  it('loses its approval with any change', () => {
    const changes: Partial<SheetContent>[] = [
      { goal: null },
      { strengths: [...content.strengths].reverse() },
      { strengths: content.strengths.slice(1) },
      { trend: content.trend.slice(1) },
      { sampleIds: [] },
    ];
    for (const change of changes) {
      setApproved(db, id, true, now);
      save(change);
      expect(sheet(id).approvedAt).toBeNull();
      expect(sheet(id).content).toEqual({ ...content, ...change });
      save({});
    }
  });

  it('keeps its approval when nothing changed', () => {
    save({});
    expect(sheet(id).approvedAt).toBe(now.toISOString());
  });

  it('refuses a percent that is changed or added', () => {
    const [point] = content.trend;
    for (const trend of [
      [{ ...point!, percent: 100 }, ...content.trend.slice(1)],
      [...content.trend, point!],
      [...content.trend, { assignmentId: 'x', title: 'Extra', day: '2027-01-08', percent: 100 }],
    ]) {
      expect(() => save({ trend })).toThrow();
    }
    expect(() => save({ missing: [{ assignmentId: 'x', title: 'Extra', day: '2027-01-08' }] })).toThrow();
    expect(sheet(id)).toMatchObject({ content, approvedAt: now.toISOString() });
  });

  it('can put back what she took off', () => {
    save({ trend: [] });
    save({});
    expect(sheet(id).content).toEqual(content);
  });

  it('refuses a sample of somebody else, and more than two', () => {
    const other = db.get<{ id: string }>('SELECT id FROM sample WHERE student_id <> ?', [id])!.id;
    expect(() => save({ sampleIds: [other] })).toThrow();
    const own = db.all<{ id: string }>('SELECT id FROM sample WHERE student_id = ?', [id]).map((row) => row.id);
    expect(own.length).toBeGreaterThan(2);
    expect(() => save({ sampleIds: own.slice(0, 3) })).toThrow('Choose two work samples at most.');
    expect(() => save({ sampleIds: [own[0]!, own[0]!] })).toThrow();
  });

  it('refuses what is too long, in words, and takes what just fits', () => {
    const line = (length: number) => ({ text: 'x'.repeat(length), sources: [] });
    expect(() => save({ strengths: [line(301)] })).toThrow('Keep each strength to 300 characters.');
    expect(() => save({ strengths: [line(1), line(1), line(1), line(1)] })).toThrow('Keep it to three strengths.');
    expect(() => save({ goal: line(401) })).toThrow('Keep the goal to 400 characters.');
    save({ strengths: [line(300), line(300), line(300)], goal: line(400) });
    expect(sheet(id).content.goal!.text).toHaveLength(400);
  });

  it('is refused where there is no sheet', () => {
    db.run('DELETE FROM conference_sheet');
    expect(() => save({})).toThrow('That conference sheet is not there any more.');
    expect(() => setApproved(db, id, true, now)).toThrow('not there any more');
    expect(() => refreshSheet(db, id, now)).toThrow('not there any more');
  });

  it('drops a sample that was deleted, which is no change of hers', () => {
    const [gone, stays] = content.sampleIds;
    db.run('DELETE FROM sample WHERE id = ?', [gone!]);
    expect(sheet(id)).toMatchObject({ content: { sampleIds: [stays] }, approvedAt: now.toISOString() });
    save({});
    expect(sheet(id)).toMatchObject({ content: { sampleIds: [stays] }, approvedAt: now.toISOString() });
  });
});

describe('scores that change', () => {
  let id: string;
  let content: SheetContent;
  beforeEach(() => {
    id = idOf(FULL);
    ({ content } = draftNew(db, id, false, now));
  });
  const reopenFirst = () =>
    db.run('UPDATE assignment_class SET final_at = NULL WHERE assignment_id = (SELECT id FROM assignment WHERE title = ?)', [content.trend[0]!.title]);

  it('marks the sheet, and nothing she takes off does', () => {
    saveSheet(db, id, { ...content, trend: [], missing: [] }, now);
    expect(isOutdated(db, id)).toBe(false);
    addNote(db, { studentId: id, tagId: null, text: 'Neat bench.', source: 'page' }, now);
    expect(sheet(id).outdated).toBe(false);
    reopenFirst();
    expect(isOutdated(db, id)).toBe(true);
    expect(sheet(id).outdated).toBe(true);
  });

  it('comes in when she asks, keeps her words and samples, and takes the approval away', () => {
    const hers = { strengths: [{ text: 'Her words', sources: [] }], goal: null, sampleIds: content.sampleIds.slice(0, 1) };
    saveSheet(db, id, { ...content, ...hers }, now);
    setApproved(db, id, true, now);
    reopenFirst();
    // The sheet has a copy of its own until then.
    expect(sheet(id)).toMatchObject({ content: { trend: content.trend }, approvedAt: now.toISOString() });
    const fresh = refreshSheet(db, id, later);
    expect(fresh).toMatchObject({ content: hers, approvedAt: null, outdated: false });
    expect(fresh.content.trend).toEqual(content.trend.slice(1));
    expect(fresh.available.trend).toEqual(content.trend.slice(1));
    expect(sheet(id)).toEqual(fresh);
  });
});

describe('work that is not final any more', () => {
  const NOT_FINAL = 'Bring in the new scores';
  let id: string;
  let content: SheetContent;
  beforeEach(() => {
    id = idOf(FULL);
    ({ content } = draftNew(db, id, false, now));
  });
  const reopen = (assignmentId: string) => db.run('UPDATE assignment_class SET final_at = NULL WHERE assignment_id = ?', [assignmentId]);

  it('can be neither approved nor printed, until the new scores are in', () => {
    setApproved(db, id, true, now);
    reopen(content.trend[0]!.assignmentId);
    expect(sheet(id)).toMatchObject({ unfinished: true, outdated: true });
    expect(() => approvedSheets(db, [id])).toThrow(FULL);
    expect(() => approvedSheets(db, [id])).toThrow(NOT_FINAL);
    expect(() => setApproved(db, id, true, now)).toThrow(NOT_FINAL);
    refreshSheet(db, id, now);
    setApproved(db, id, true, now);
    expect(approvedSheets(db, [id])).toHaveLength(1);
  });

  it('can be, once she has taken that entry off', () => {
    reopen(content.trend[0]!.assignmentId);
    saveSheet(db, id, { ...content, trend: content.trend.slice(1) }, now);
    setApproved(db, id, true, now);
    expect(approvedSheets(db, [id])[0]!.content.trend).toEqual(content.trend.slice(1));
  });

  it('counts for missing work and for an assignment that is gone', () => {
    const late = db
      .all<{ id: string }>('SELECT DISTINCT student_id AS id FROM score WHERE status = ?', ['missing'])
      .map((row) => draftNew(db, row.id, false, now))
      .find((each) => each.content.missing.length > 0)!;
    setApproved(db, late.student.id, true, now);
    reopen(late.content.missing[0]!.assignmentId);
    expect(() => approvedSheets(db, [late.student.id])).toThrow(NOT_FINAL);
    db.run('DELETE FROM assignment WHERE id = ?', [content.trend[0]!.assignmentId]);
    expect(() => setApproved(db, id, true, now)).toThrow(NOT_FINAL);
  });

  it('names each student it is about in a batch, and tells two of one name apart', () => {
    const [one, two, fine] = [id, ...allStudents().map((s) => s.id).filter((each) => each !== id)] as [string, string, string];
    db.run('UPDATE student SET name = ? WHERE id = ?', [FULL, two]);
    for (const each of [one, two, fine]) {
      draftNew(db, each, false, now);
      setApproved(db, each, true, now);
    }
    db.run('UPDATE assignment_class SET final_at = NULL');
    db.run("UPDATE conference_sheet SET content = json_set(content, '$.content.trend', json('[]'), '$.content.missing', json('[]')) WHERE student_id = ?", [fine]);
    const codes = [one, two].map((each) => db.get<{ code: string }>('SELECT code FROM student WHERE id = ?', [each])!.code);
    expect(() => approvedSheets(db, [fine, one, two])).toThrow(`${FULL} (${codes[0]}), ${FULL} (${codes[1]})`);
  });

  it('does not hold back a score that changed and is still final', () => {
    setApproved(db, id, true, now);
    db.run("UPDATE score SET status = 'missing' WHERE assignment_id = ? AND student_id = ?", [content.trend[0]!.assignmentId, id]);
    expect(sheet(id)).toMatchObject({ unfinished: false, outdated: true });
    expect(approvedSheets(db, [id])).toHaveLength(1);
  });
});

describe('the class', () => {
  const classOf = (id: string) => db.get<{ id: string }>('SELECT class_id AS id FROM enrolment WHERE student_id = ?', [id])!.id;

  it('lists who is in it now, with how far each sheet is', () => {
    const id = idOf(FULL);
    const classId = classOf(id);
    const all = listSheets(db, classId);
    expect(new Set(all.map(({ state }) => state))).toEqual(new Set(['none']));
    const other = all.find(({ student }) => student.id !== id)!.student.id;
    draftNew(db, id, false, now);
    draftNew(db, other, false, now);
    setApproved(db, id, true, now);
    db.run('UPDATE assignment_class SET final_at = NULL');
    const state = (studentId: string) => listSheets(db, classId).find(({ student }) => student.id === studentId);
    expect(state(id)).toMatchObject({ state: 'approved', outdated: true });
    expect(state(other)).toMatchObject({ state: 'draft' });
    db.run("UPDATE enrolment SET left_on = '2027-01-08' WHERE student_id = ?", [other]);
    expect(state(other)).toBeUndefined();
  });

  it('gets a draft for each who has none, and touches no other', () => {
    const id = idOf(FULL);
    const classId = classOf(id);
    const [left] = listSheets(db, classId).filter(({ student }) => student.id !== id);
    db.run("UPDATE enrolment SET left_on = '2027-01-08' WHERE student_id = ?", [left!.student.id]);
    const { content } = draftNew(db, id, false, now);
    saveSheet(db, id, { ...content, goal: { text: 'Mine', sources: [] } }, now);
    setApproved(db, id, true, now);
    const mine = sheet(id);
    const count = listSheets(db, classId).length;
    expect(draftMissing(db, classId, later)).toEqual({ drafted: count - 1 });
    expect(sheet(id)).toEqual(mine);
    expect(getSheet(db, left!.student.id)).toBeNull();
    expect(draftMissing(db, classId, later)).toEqual({ drafted: 0 });
    expect(sheet(id)).toEqual(mine);
  });

  it('gives sheets to print only if each is approved', () => {
    const [one, two] = allStudents().map(({ id }) => id) as [string, string];
    draftNew(db, one, false, now);
    draftNew(db, two, false, now);
    setApproved(db, one, true, now);
    expect(() => approvedSheets(db, [one, two])).toThrow(/^The conference sheet of .* is not approved\. Approve it first\.$/);
    expect(() => approvedSheets(db, [allStudents()[2]!.id])).toThrow('not approved');
    expect(() => approvedSheets(db, [])).toThrow();
    setApproved(db, two, true, now);
    expect(approvedSheets(db, [two, one, two]).map(({ student }) => student.id)).toEqual([two, one]);
    db.run('UPDATE enrolment SET left_on = ? WHERE student_id = ?', ['2027-01-08', one]);
    expect(approvedSheets(db, [one])[0]).toMatchObject({ classNames: [] });
    setApproved(db, one, false, now);
    expect(() => approvedSheets(db, [one])).toThrow('not approved');
  });
});
