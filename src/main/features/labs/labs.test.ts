import { beforeEach, describe, expect, it } from 'vitest';
import type { LabContent, StarterLab } from '../../../shared/content-formats';
import { blankLab } from '../../../shared/lab-record';
import { SAFETY_STEPS } from '../../../shared/labs/words';
import type { SafetyStep } from '../../../shared/types';
import { starterLabs } from '../../content';
import { addTask, listTasks } from '../../repos/tasks';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { addClaudeLab, deleteLab, getLab, listLabs, saveLab, seedLabs, setLabVerified, unseeded } from './labs';
import { confirmSafety } from './safety';

const now = new Date('2027-01-08T15:00:00Z');
const later = new Date('2027-01-09T15:00:00Z');
const starters = starterLabs.slice(0, 3);
const enzymes = starterLabs.find(({ key }) => key === 'enzymes')!;
const GONE = 'That lab is no longer there.';

let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

const addLab = (into: Db, content: LabContent = enzymes.lab) =>
  saveLab(into, { id: null, content, unitId: null }, now).id;
function confirm(into: Db, id: string, steps: readonly SafetyStep[]) {
  for (const step of steps) confirmSafety(into, id, step, true, now);
}
const confirmAll = (into: Db, id: string) => confirm(into, id, SAFETY_STEPS);
function addUnit() {
  db.run(`INSERT INTO course(id, name, folder, position) VALUES('c', 'Biology', 'Biology', 0);
    INSERT INTO unit(id, course_id, name, folder, position) VALUES('u', 'c', 'Cells', 'Cells', 0);`);
}
const seed = (labs: StarterLab[] = starters) => db.transaction(() => seedLabs(db, labs, now));

describe('saveLab', () => {
  it.each([
    ['teacherNotes', 'x', false],
    ['title', 'New', false],
    ['topic', 'x', false],
    ['drivingQuestion', 'x', false],
    ['analysisQuestions', [], false],
    ['dataTables', [], false],
    ['costPerGroup', null, false],
    ['materials', [], true],
    ['equipment', [], true],
    ['procedures', blankLab('x').procedures, true],
    ['hazards', [], true],
    ['prepSteps', [], true],
  ] as const)('a change to %s resets the check: %s', (field, value, reset) => {
    const id = addLab(db);
    confirmAll(db, id);
    const { content } = getLab(db, id);
    const changed = { ...content, [field]: value } as LabContent;
    expect(saveLab(db, { id, content: changed, unitId: null }, now).safetyReset).toBe(reset);
    expect(Object.values(getLab(db, id).safety).every(Boolean)).toBe(!reset);
    expect(Object.values(getLab(db, id).safety).some(Boolean)).toBe(!reset);
    expect(getLab(db, id).content).toEqual(changed);
  });

  it('resets for a change deep inside a list', () => {
    const id = addLab(db);
    confirmAll(db, id);
    const content = structuredClone(getLab(db, id).content);
    content.materials[0]!.amount += 1;
    expect(saveLab(db, { id, content, unitId: null }, now).safetyReset).toBe(true);
    expect(listLabs(db)[0]!.safetyDone).toBe(0);
  });

  it('resets for the words of a prep step, not for its day or its place', () => {
    const [mix, fill] = [{ text: 'Mix', daysBefore: 1 }, { text: 'Fill', daysBefore: 0 }];
    const id = addLab(db, { ...enzymes.lab, prepSteps: [mix, fill] });
    const resets = (prepSteps: LabContent['prepSteps']) => {
      saveLab(db, { id, content: { ...enzymes.lab, prepSteps: [mix, fill] }, unitId: null }, now);
      confirmAll(db, id);
      return saveLab(db, { id, content: { ...enzymes.lab, prepSteps }, unitId: null }, now).safetyReset;
    };
    expect(resets([{ ...mix, daysBefore: 3 }, fill])).toBe(false);
    expect(resets([fill, mix])).toBe(false);
    expect(resets([mix, fill, { text: '', daysBefore: 0 }])).toBe(false); // nothing is written in it
    expect(resets([mix, { ...fill, text: 'Fill the baths' }])).toBe(true);
    expect(resets([mix])).toBe(true);
    expect(resets([mix, fill, mix])).toBe(true);
  });

  it('says that the check starts over only if something was confirmed', () => {
    const id = addLab(db);
    const save = (content: LabContent) => saveLab(db, { id, content, unitId: null }, now).safetyReset;
    expect(save({ ...enzymes.lab, hazards: [] })).toBe(false);
    confirm(db, id, ['risks']);
    expect(save(enzymes.lab)).toBe(true);
    expect(save({ ...enzymes.lab, hazards: [] })).toBe(false);
  });

  it('says that planned runs keep their prep tasks, only if prep changed and a run is still to come', () => {
    const [mix, fill] = [{ text: 'Mix', daysBefore: 1 }, { text: 'Fill', daysBefore: 0 }];
    const lab = { ...enzymes.lab, prepSteps: [mix, fill] };
    const id = addLab(db, lab);
    const addRun = (labId: string, date: string) =>
      db.run('INSERT INTO lab_run VALUES(?, ?, ?, 5, 8, 10, ?)', [date, labId, date, now.toISOString()]);
    const keeps = (prepSteps: LabContent['prepSteps']) => {
      saveLab(db, { id, content: lab, unitId: null }, now);
      return saveLab(db, { id, content: { ...lab, prepSteps }, unitId: null }, now).runsKeepOldPrep;
    };
    addRun(id, '2027-01-07');
    addRun(addLab(db), '2027-01-20');
    expect(keeps([mix])).toBe(false);
    addRun(id, '2027-01-08'); // today
    expect(keeps([mix])).toBe(true);
    expect(keeps([{ ...mix, daysBefore: 2 }, fill])).toBe(true);
    expect(keeps([fill, mix])).toBe(false);
    expect(saveLab(db, { id, content: { ...lab, prepSteps: [fill, mix], hazards: [] }, unitId: null }, now).runsKeepOldPrep).toBe(false);
  });

  it('leaves the check of another lab alone', () => {
    const [id, other] = [addLab(db), addLab(db)];
    confirmAll(db, other);
    saveLab(db, { id, content: { ...enzymes.lab, hazards: [] }, unitId: null }, now);
    expect(Object.values(getLab(db, other).safety).every(Boolean)).toBe(true);
  });

  it('does not reset for the same content in another key order', () => {
    const id = addLab(db);
    confirmAll(db, id);
    const reordered = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(reordered);
      if (typeof value !== 'object' || value === null) return value;
      return Object.fromEntries(Object.entries(value).reverse().map(([key, part]) => [key, reordered(part)]));
    };
    const content = reordered(getLab(db, id).content) as LabContent;
    expect(Object.keys(content)[0]).toBe('prepSteps');
    expect(saveLab(db, { id, content, unitId: null }, now).safetyReset).toBe(false);
    expect(Object.values(getLab(db, id).safety).every(Boolean)).toBe(true);
  });

  it('makes a new lab her own and verified, with no check done', () => {
    const { id, safetyReset } = saveLab(db, { id: null, content: blankLab('My lab'), unitId: null }, now);
    expect(safetyReset).toBe(false);
    expect(getLab(db, id)).toEqual({
      id,
      content: blankLab('My lab'),
      unitId: null,
      source: 'own',
      verified: true,
      safety: { sds: null, risks: null, actions: null, 'trial-run': null },
      runs: [],
    });
  });

  it('keeps where a starter lab came from and whether she has verified it', () => {
    seed([enzymes]);
    const { id } = listLabs(db)[0]!;
    saveLab(db, { id, content: { ...enzymes.lab, materials: [] }, unitId: null }, now);
    expect(getLab(db, id)).toMatchObject({ source: 'starter', verified: false });
    setLabVerified(db, id, true, now);
    saveLab(db, { id, content: { ...enzymes.lab, hazards: [] }, unitId: null }, now);
    expect(getLab(db, id)).toMatchObject({ source: 'starter', verified: true });
  });

  it('puts a lab in a unit and takes it out, and refuses a unit that is not there', () => {
    addUnit();
    const id = addLab(db);
    confirmAll(db, id);
    expect(saveLab(db, { id, content: enzymes.lab, unitId: 'u' }, now).safetyReset).toBe(false);
    expect(listLabs(db)[0]).toMatchObject({ unitId: 'u', unitName: 'Cells' });
    expect(() => saveLab(db, { id, content: enzymes.lab, unitId: 'no' }, now)).toThrow(
      'That unit is no longer there. Choose another one.',
    );
    expect(getLab(db, id).unitId).toBe('u');
    saveLab(db, { id, content: enzymes.lab, unitId: null }, now);
    expect(listLabs(db)[0]).toMatchObject({ unitId: null, unitName: null });
  });

  it('does not bring back a lab that was deleted', () => {
    expect(() => saveLab(db, { id: 'no', content: enzymes.lab, unitId: null }, now)).toThrow(GONE);
    expect(listLabs(db)).toEqual([]);
  });
});

describe('seedLabs', () => {
  it('adds starters once, also after one is deleted', () => {
    seed();
    deleteLab(db, listLabs(db)[0]!.id);
    seed();
    expect(listLabs(db)).toHaveLength(starters.length - 1);
  });

  it('adds them as they are, as drafts from the app', () => {
    seed([enzymes]);
    const [lab] = listLabs(db);
    expect(lab).toEqual({
      id: lab!.id,
      title: 'Enzymes and temperature',
      topic: 'Enzymes',
      drivingQuestion: enzymes.lab.drivingQuestion,
      periods: { min: 1, max: 2 },
      costPerGroup: 0.75,
      equipment: enzymes.lab.equipment.map(({ name }) => name),
      unitId: null,
      unitName: null,
      verified: false,
      safetyDone: 0,
    });
    expect(getLab(db, lab!.id)).toMatchObject({ content: enzymes.lab, source: 'starter', verified: false });
  });

  it('adds only what is new, and says what that is', () => {
    expect(unseeded(db, starters)).toEqual(starters);
    seed(starters.slice(0, 2));
    expect(unseeded(db, starters)).toEqual([starters[2]]);
    seed();
    expect(unseeded(db, starters)).toEqual([]);
    expect(listLabs(db)).toHaveLength(3);
  });

  it('leaves alone one that is there already', () => {
    seed([enzymes]);
    const { id } = listLabs(db)[0]!;
    saveLab(db, { id, content: { ...enzymes.lab, title: 'Hers now' }, unitId: null }, now);
    db.run('DELETE FROM starter_seed');
    seed([enzymes, starters[0]!]);
    expect(listLabs(db).map(({ title }) => title).sort()).toEqual([starters[0]!.lab.title, 'Hers now'].sort());
    expect(unseeded(db, [enzymes, starters[0]!])).toEqual([]);
  });

  it('is not confused by a starter checklist with the same key', () => {
    db.run('INSERT INTO starter_seed(key) VALUES(?)', [enzymes.key]);
    seed([enzymes]);
    expect(listLabs(db)).toHaveLength(1);
  });
});

describe('listLabs and getLab', () => {
  it('lists by title, whatever the case', () => {
    for (const title of ['osmosis', 'Enzymes', 'Zebra fish', 'DNA']) addLab(db, blankLab(title));
    expect(listLabs(db).map(({ title }) => title)).toEqual(['DNA', 'Enzymes', 'osmosis', 'Zebra fish']);
  });

  it('counts the four steps of the check and nothing else', () => {
    const id = addLab(db);
    confirm(db, id, ['sds', 'risks']);
    db.run("INSERT INTO lab_safety(lab_id, step, confirmed_at) VALUES(?, 'an older step', '')", [id]);
    expect(listLabs(db)[0]!.safetyDone).toBe(2);
    expect(getLab(db, id).safety).toEqual({
      sds: now.toISOString(),
      risks: now.toISOString(),
      actions: null,
      'trial-run': null,
    });
  });

  it('has the days a lab is planned for, the first one first', () => {
    const id = addLab(db);
    for (const [run, date] of [['b', '2027-02-01'], ['a', '2027-01-14']] as const) {
      db.run('INSERT INTO lab_run VALUES(?, ?, ?, 5, 8, 12.5, ?)', [run, id, date, now.toISOString()]);
    }
    expect(getLab(db, id).runs).toEqual([
      { id: 'a', labId: id, date: '2027-01-14', sections: 5, groupsPerSection: 8, sparePercent: 12.5 },
      { id: 'b', labId: id, date: '2027-02-01', sections: 5, groupsPerSection: 8, sparePercent: 12.5 },
    ]);
  });

  it('says so when a lab is gone', () => {
    expect(() => getLab(db, 'no')).toThrow(GONE);
  });
});

it('verifies a lab once, and can take it back', () => {
  seed([enzymes]);
  const { id } = listLabs(db)[0]!;
  setLabVerified(db, id, true, now);
  setLabVerified(db, id, true, later);
  expect(listLabs(db)[0]!.verified).toBe(true);
  expect(db.get('SELECT verified_at FROM lab')).toEqual({ verified_at: now.toISOString() });
  setLabVerified(db, id, false, later);
  expect(getLab(db, id).verified).toBe(false);
  expect(() => setLabVerified(db, 'no', true, now)).toThrow(GONE);
});

it('takes planned dates and their prep along when a lab is deleted, and keeps her own tasks', () => {
  const id = addLab(db);
  confirmAll(db, id);
  db.run("INSERT INTO lab_run VALUES('r', ?, '2027-01-14', 1, 8, 10, '')", [id]);
  addTask(db, { title: 'Mix the yeast', link: { kind: 'lab', id }, source: 'lab-prep', labRunId: 'r', prepDaysBefore: 0 }, now);
  addTask(db, { title: 'Ask about goggles', link: { kind: 'lab', id } }, now);
  deleteLab(db, id);
  expect(listLabs(db)).toEqual([]);
  expect(listTasks(db)).toMatchObject([{ title: 'Ask about goggles', link: null }]);
  expect(db.all('SELECT * FROM lab_safety')).toEqual([]);
});

describe('addClaudeLab', () => {
  const UNDONE = { sds: null, risks: null, actions: null, 'trial-run': null };

  it('adds a lab that is from Claude, not verified, and with no safety step done', () => {
    addUnit();
    const id = addClaudeLab(db, enzymes.lab, 'u', now);
    expect(getLab(db, id)).toEqual({
      id, content: enzymes.lab, unitId: 'u', source: 'claude', verified: false, safety: UNDONE, runs: [],
    });
  });

  it('is listed as any other lab is', () => {
    const own = addLab(db);
    const id = addClaudeLab(db, enzymes.lab, null, now);
    const [first, second] = listLabs(db);
    expect([first!.id, second!.id]).toEqual([own, id]);
    expect(second).toEqual({ ...first, id, verified: false });
  });

  it('takes nothing from Claude but what is in a lab', () => {
    for (const more of [{ source: 'own' }, { verified: true }, { verified_at: now.toISOString() }, { safety: { sds: 'x' } }, { id: 'x' }]) {
      expect(() => addClaudeLab(db, { ...enzymes.lab, ...more }, null, now), JSON.stringify(more)).toThrow();
    }
    expect(listLabs(db)).toEqual([]);
  });

  it('stays from Claude and not verified after she edits it', () => {
    const id = addClaudeLab(db, enzymes.lab, null, now);
    saveLab(db, { id, content: { ...enzymes.lab, title: 'Mine' }, unitId: null }, later);
    expect(getLab(db, id)).toMatchObject({ source: 'claude', verified: false, safety: UNDONE });
  });

  it('says so when the unit is gone, and adds nothing', () => {
    expect(() => addClaudeLab(db, enzymes.lab, 'gone', now)).toThrow('That unit is no longer there.');
    expect(listLabs(db)).toEqual([]);
  });
});
