import { beforeEach, expect, it } from 'vitest';
import type { MaterialKind } from '../../../shared/contract/library';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import type { Found, FoundFile, FoundUnit } from './scan';
import { planSync, syncLibrary } from './sync';

type Files = (string | FoundFile)[];

let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

const file = (path: string, bytes = path.length, modifiedMs = 1000 + path.length): FoundFile => ({ path, bytes, modifiedMs });
const tree = (courses: Record<string, Record<string, Files>>): Found => ({
  courses: Object.entries(courses).map(([folder, units]) => ({
    folder,
    units: Object.entries(units).map(([unit, files]) => ({
      folder: unit,
      files: files.map((f) => (typeof f === 'string' ? file(f) : f)),
    })),
  })),
  looseFiles: 0,
});
const sync = (courses: Parameters<typeof tree>[0]) => syncLibrary(db, tree(courses));
/** As the app does while it goes on following one library folder. */
const syncLive = (courses: Parameters<typeof tree>[0]) => syncLibrary(db, tree(courses), { followEmpty: true });
/** Which id has which folder. */
const ids = () => Object.fromEntries(units().map((u) => [u.folder, u.id]));

interface UnitRow { id: string; name: string; folder: string; missing: number; course_id: string }
const courses = () => db.all<{ id: string; name: string; folder: string }>('SELECT * FROM course ORDER BY position');
const units = () => db.all<UnitRow>('SELECT * FROM unit ORDER BY position');
const unit = (folder: string) => units().find((u) => u.folder === folder)!;
const materials = () => db.all<{ id: string; path: string; kind: string }>('SELECT id, path, kind FROM material ORDER BY path');
const paths = () => materials().map((m) => m.path);
const kind = (path: string) => materials().find((m) => m.path === path)?.kind;
const setKind = (path: string, to: MaterialKind) => db.run('UPDATE material SET kind = ? WHERE path = ?', [to, path]);

it('adds what is new, with a guess at each kind, and then has nothing to do', () => {
  const found = { Biology: { Enzymes: ['notes.pdf', 'week 2/Lab.docx'], Cells: [] }, Chemistry: {} };
  expect(sync(found)).toBe(true);
  expect(courses().map((c) => c.name)).toEqual(['Biology', 'Chemistry']);
  expect(units().map((u) => u.name)).toEqual(['Enzymes', 'Cells']);
  expect(materials()).toMatchObject([{ path: 'notes.pdf', kind: 'other' }, { path: 'week 2/Lab.docx', kind: 'lab' }]);
  expect(planSync(db, tree(found))).toEqual([]);
  expect(sync(found)).toBe(false);
});

it('follows a unit and a file renamed in Finder', () => {
  sync({ Biology: { Enzymes: ['notes.pdf', 'Lab.docx'] } });
  const before = units()[0];
  setKind('notes.pdf', 'reading');
  expect(sync({ Biology: { 'Unit 3 Enzymes': ['notes.pdf', 'Lab.docx'] } })).toBe(true);
  expect(units()).toEqual([{ ...before, name: 'Unit 3 Enzymes', folder: 'Unit 3 Enzymes' }]);
  expect(kind('notes.pdf')).toBe('reading');

  const { id } = materials().find((m) => m.path === 'notes.pdf')!;
  expect(sync({ Biology: { 'Unit 3 Enzymes': [{ ...file('notes.pdf'), path: 'old/intro.pdf' }, 'Lab.docx'] } })).toBe(true);
  expect(materials()).toContainEqual({ id, path: 'old/intro.pdf', kind: 'reading' });
  expect(materials()).toHaveLength(2);
});

it('does not guess which of two files with the same size and time was renamed', () => {
  sync({ Biology: { Enzymes: [file('a.pdf', 5, 5), file('b.pdf', 5, 5)] } });
  setKind('a.pdf', 'reading');
  sync({ Biology: { Enzymes: [file('c.pdf', 5, 5), file('b.pdf', 5, 5)] } });
  expect(kind('c.pdf')).toBe('reading'); // one gone, one new: no doubt here
  sync({ Biology: { Enzymes: [file('d.pdf', 5, 5), file('e.pdf', 5, 5)] } });
  expect([kind('d.pdf'), kind('e.pdf')]).toEqual(['other', 'other']);
});

it('keeps the id and kind of a file that was edited', () => {
  sync({ Biology: { Enzymes: ['notes.pdf'] } });
  setKind('notes.pdf', 'reading');
  const [{ id }] = materials();
  expect(sync({ Biology: { Enzymes: [file('notes.pdf', 99, 99)] } })).toBe(true);
  expect(materials()).toEqual([{ id, path: 'notes.pdf', kind: 'reading' }]);
  expect(db.get('SELECT bytes, modified_ms FROM material')).toEqual({ bytes: 99, modified_ms: 99 });
});

it('marks a vanished unit as missing, keeps its links, and changes nothing the second time', () => {
  sync({ Biology: { Enzymes: ['notes.pdf'], Cells: [] } });
  const before = unit('Enzymes');
  db.run(`INSERT INTO lab VALUES('l', NULL, ?, 'Lab', '{}', 'own', NULL, '', '')`, [before.id]);
  expect(sync({ Biology: { Cells: [] } })).toBe(true);
  expect(unit('Enzymes')).toEqual({ ...before, missing: 1 });
  expect(db.get('SELECT unit_id FROM lab')).toEqual({ unit_id: before.id });
  expect(paths()).toEqual(['notes.pdf']);
  expect(sync({ Biology: { Cells: [] } })).toBe(false);

  expect(sync({ Biology: { Cells: [], Enzymes: ['notes.pdf'] } })).toBe(true);
  expect(unit('Enzymes')).toEqual(before);
});

it('follows a missing unit that turns up later under another name', () => {
  sync({ Biology: { Enzymes: ['notes.pdf'] } });
  const [{ id }] = units();
  sync({ Biology: {} });
  sync({ Biology: { Proteins: ['notes.pdf'] } });
  expect(units()).toMatchObject([{ id, folder: 'Proteins', missing: 0 }]);
});

it('does not guess when two units or two folders could be the one', () => {
  sync({ Biology: { A: ['x.pdf'], B: ['x.pdf'] } });
  sync({ Biology: { C: ['x.pdf'] } });
  expect(units()).toMatchObject([{ folder: 'A', missing: 1 }, { folder: 'B', missing: 1 }, { folder: 'C', missing: 0 }]);

  sync({ Art: { D: ['y.pdf'] }, Biology: { C: ['x.pdf'] } });
  const { id } = unit('D');
  sync({ Art: { E: ['y.pdf'], F: ['y.pdf'] }, Biology: { C: ['x.pdf'] } });
  expect(unit('D')).toMatchObject({ id, missing: 1 });
  expect(units()).toHaveLength(6);
});

it('follows an empty unit renamed just now, but gives a long missing one to no empty folder', () => {
  sync({ Biology: { Enzymes: [] } });
  const [{ id }] = units();
  syncLive({ Biology: { Proteins: [] } });
  expect(units()).toMatchObject([{ id, folder: 'Proteins' }]);
  syncLive({ Biology: {} });
  syncLive({ Biology: { 'untitled folder': [] } });
  expect(units()).toMatchObject([{ id, folder: 'Proteins', missing: 1 }, { folder: 'untitled folder', missing: 0 }]);
});

it('takes an empty folder for no other while it was not looking', () => {
  sync({ Biology: { Enzymes: [] } });
  sync({ Biology: { Proteins: [] } });
  expect(units()).toMatchObject([{ folder: 'Enzymes', missing: 1 }, { folder: 'Proteins', missing: 0 }]);
});

it('follows a renamed course with everything in it', () => {
  sync({ Biology: { Enzymes: ['notes.pdf'], Cells: [] }, Art: { Color: ['a.pdf'] } });
  setKind('notes.pdf', 'reading');
  const before = { course: courses()[0], units: units(), materials: materials() };
  expect(sync({ 'AP Biology': { Enzymes: ['notes.pdf'], Cells: [] }, Art: { Color: ['a.pdf'] } })).toBe(true);
  expect(courses()[0]).toEqual({ ...before.course, name: 'AP Biology', folder: 'AP Biology' });
  expect(units()).toEqual(before.units);
  expect(materials()).toEqual(before.materials);
});

it('follows a renamed course that had a missing unit', () => {
  sync({ Biology: { Enzymes: ['notes.pdf'], Cells: ['c.pdf'] } });
  const [{ id }] = courses();
  sync({ Biology: { Enzymes: ['notes.pdf'] } });
  sync({ Bio: { Enzymes: ['notes.pdf'] } });
  expect(courses()).toMatchObject([{ id, folder: 'Bio' }]);
  expect(units()).toMatchObject([{ folder: 'Enzymes', missing: 0 }, { folder: 'Cells', missing: 1 }]);
});

it('does not guess between two renamed courses with the same in them', () => {
  sync({ A: { One: ['x.pdf'] }, B: { One: ['x.pdf'] } });
  sync({ C: { One: ['x.pdf'] } });
  expect(courses().map((c) => c.folder)).toEqual(['A', 'B', 'C']);
  expect(units().map((u) => u.missing)).toEqual([1, 1, 0]);
});

it('keeps a course whose folder is gone for as long as it has units', () => {
  sync({ Biology: { Enzymes: ['notes.pdf'] }, Art: {} });
  const before = { courses: courses(), units: units() };
  expect(sync({})).toBe(true);
  expect(courses()).toEqual([before.courses[0]]);
  expect(units()).toEqual([{ ...before.units[0], missing: 1 }]);
  expect(sync({})).toBe(false);
  sync({ Biology: { Enzymes: ['notes.pdf'] } });
  expect(units()).toEqual(before.units);
  db.run('DELETE FROM unit');
  sync({});
  expect(courses()).toEqual([]);
});

it('takes names that differ only in capitals as the same, and the one on the disk wins', () => {
  sync({ Biology: { Enzymes: ['Notes.pdf'] } });
  const before = { course: courses()[0], unit: units()[0] };
  expect(sync({ BIOLOGY: { enzymes: ['Notes.pdf'] } })).toBe(true);
  expect(courses()).toEqual([{ ...before.course, name: 'BIOLOGY', folder: 'BIOLOGY' }]);
  expect(units()).toEqual([{ ...before.unit, name: 'enzymes', folder: 'enzymes' }]);
  // A disk that does tell them apart can have both.
  sync({ BIOLOGY: { enzymes: ['Notes.pdf'], Enzymes: [] } });
  expect(units()).toMatchObject([{ id: before.unit.id, folder: 'enzymes' }, { folder: 'Enzymes' }]);
});

it('keeps the name she typed while the folder stays the same', () => {
  sync({ Biology: { 'Unit 3 Enzymes': [] } });
  db.run(`UPDATE unit SET name = 'Unit 3: Enzymes'`);
  expect(sync({ Biology: { 'Unit 3 Enzymes': [] } })).toBe(false);
});

it('shows a slash typed in Finder, which the disk keeps as a colon', () => {
  sync({ Biology: { 'Light:dark': [] } });
  expect(units()).toMatchObject([{ name: 'Light/dark', folder: 'Light:dark' }]);
});

it('leaves alone what it knows about a folder that cannot be read', () => {
  sync({ Art: { Color: ['a.pdf'] }, Biology: { Cells: ['c.pdf'], Enzymes: ['notes.pdf', 'week 2/Lab.docx', 'week 20.pdf'] } });
  const before = [courses(), units(), materials()];
  const unreadable = (folder: string, files: string[], at: string[]): FoundUnit => ({ folder, files: files.map((f) => file(f)), unreadable: at });
  const found: Found = {
    courses: [
      { folder: 'Art', units: [], unreadable: true },
      { folder: 'Biology', units: [unreadable('Cells', [], ['']), unreadable('Enzymes', ['notes.pdf', 'week 20.pdf'], ['week 2'])] },
    ],
    looseFiles: 0,
  };
  expect(syncLibrary(db, found)).toBe(false);
  expect([courses(), units(), materials()]).toEqual(before);

  // The part that can be read is still followed.
  found.courses[1].units[1] = unreadable('Enzymes', ['new.pdf'], ['week 2']);
  expect(syncLibrary(db, found)).toBe(true);
  expect(paths()).toEqual(['a.pdf', 'c.pdf', 'new.pdf', 'week 2/Lab.docx']);
});

it('waits to add a folder until it can be read, so that a renamed one is still followed', () => {
  sync({ Biology: { Enzymes: ['notes.pdf'] } });
  const [{ id }] = units();
  syncLibrary(db, { courses: [{ folder: 'Biology', units: [{ folder: 'Proteins', files: [], unreadable: [''] }] }], looseFiles: 0 });
  expect(units()).toMatchObject([{ id, folder: 'Enzymes', missing: 1 }]);
  sync({ Biology: { Proteins: ['notes.pdf'] } });
  expect(units()).toMatchObject([{ id, folder: 'Proteins', missing: 0 }]);
});

it('follows units renumbered in one go', () => {
  sync({ Biology: { 'Unit 3': ['a.pdf', 'b.pdf'], 'Unit 4': ['c.pdf'] } });
  const before = ids();
  setKind('c.pdf', 'reading');
  sync({ Biology: { 'Unit 4': ['a.pdf', 'b.pdf'], 'Unit 5': ['c.pdf'] } });
  expect(ids()).toEqual({ 'Unit 4': before['Unit 3'], 'Unit 5': before['Unit 4'] });
  expect(units().map((u) => u.name)).toEqual(['Unit 4', 'Unit 5']);
  expect(kind('c.pdf')).toBe('reading');
});

it('follows two units, and two courses, that swapped names', () => {
  sync({ Biology: { A: ['a.pdf'], B: ['bb.pdf'] }, Art: { Color: ['ccc.pdf'] } });
  const before = ids();
  const [biology, art] = courses();
  sync({ Biology: { A: ['bb.pdf'], B: ['a.pdf'] }, Art: { Color: ['ccc.pdf'] } });
  expect(ids()).toMatchObject({ A: before.B, B: before.A });
  const swapped = { Art: { A: ['bb.pdf'], B: ['a.pdf'] }, Biology: { Color: ['ccc.pdf'] } };
  sync(swapped);
  expect(courses()).toMatchObject([{ id: biology.id, folder: 'Art' }, { id: art.id, folder: 'Biology' }]);
  expect(ids()).toMatchObject({ A: before.B, B: before.A, Color: before.Color });
  expect(sync(swapped)).toBe(false);
});

it('follows a renamed unit, and a renamed course, with a file added or edited', () => {
  sync({ Biology: { Enzymes: ['a.pdf', 'b.pdf', 'c.pdf'] } });
  const before = ids();
  const [{ id }] = courses();
  sync({ Biology: { Proteins: ['a.pdf', 'b.pdf', file('c.pdf', 999), 'new.pdf'] } });
  expect(ids()).toEqual({ Proteins: before.Enzymes });
  sync({ Bio: { Proteins: ['a.pdf', 'b.pdf', file('c.pdf', 999), file('new.pdf', 888), 'newer.pdf'] } });
  expect(courses()).toMatchObject([{ id, folder: 'Bio' }]);
  expect(ids()).toEqual({ Proteins: before.Enzymes });
});

it('never moves an id for an edit under the same name', () => {
  sync({ Biology: { Enzymes: ['a.pdf', 'b.pdf'], Cells: ['c.pdf'], Empty: [] } });
  const before = ids();
  const [{ id }] = courses();
  sync({ Biology: { Enzymes: [file('a.pdf', 99), 'z.pdf'], Cells: [file('c.pdf', 77)], Empty: [] } });
  expect(ids()).toEqual(before);
  expect(courses()).toMatchObject([{ id }]);
  // A copy does not take the id from the original.
  sync({ Biology: { Enzymes: [file('a.pdf', 99), 'z.pdf'], 'Enzymes copy': [file('a.pdf', 99), 'z.pdf'], Cells: [], Empty: [] } });
  expect(ids()).toMatchObject(before);
  // All files of one unit moved into an empty one: both keep their ids.
  sync({ Biology: { Enzymes: [], 'Enzymes copy': [], Cells: [], Empty: [file('a.pdf', 99), 'z.pdf'] } });
  expect(ids()).toMatchObject(before);
});

it('keeps a unit whose folder is gone when another has taken its name', () => {
  sync({ Biology: { 'Unit 3': ['a.pdf'], 'Unit 4': ['bb.pdf'] } });
  const before = ids();
  const taken = { Biology: { 'Unit 4': ['a.pdf'] } };
  sync(taken);
  expect(units()).toMatchObject([
    { id: before['Unit 3'], name: 'Unit 4', folder: 'Unit 4', missing: 0 },
    { id: before['Unit 4'], name: 'Unit 4', missing: 1 },
  ]);
  expect(sync(taken)).toBe(false);
  sync({ Biology: { 'Unit 3': ['a.pdf'], 'Unit 4': ['bb.pdf'] } });
  expect(ids()).toEqual(before);
  expect(units().map((u) => [u.name, u.missing])).toEqual([['Unit 3', 0], ['Unit 4', 0]]);
});

it('takes no unrelated course for one that had only empty units', () => {
  sync({ Biology: { 'Unit 1': [] } });
  const [biology] = courses();
  const [{ id }] = units();
  syncLive({});
  syncLive({ Chemistry: { 'Unit 1': [] } });
  expect(courses()).toMatchObject([biology, { folder: 'Chemistry' }]);
  expect(units()).toMatchObject([{ id, missing: 1 }, { missing: 0 }]);
});

it('gives all ids back after another library folder with the same empty units', () => {
  const biology = { Biology: { 'Unit 1': [], 'Unit 2': [] } };
  sync(biology);
  const before = [courses(), units()];
  sync({ Chemistry: { 'Unit 1': [], 'Unit 2': [] } });
  expect(courses().map((c) => c.folder)).toEqual(['Biology', 'Chemistry']);
  sync(biology);
  expect(courses()).toContainEqual(before[0][0]);
  expect(units()).toEqual(expect.arrayContaining(before[1]));
});

it('follows a course with empty units that was renamed just now', () => {
  sync({ Biology: { 'Unit 1': [], 'Unit 2': [] } });
  const before = { id: courses()[0].id, units: units() };
  syncLive({ Bio: { 'Unit 1': [], 'Unit 2': [] } });
  expect(courses()).toMatchObject([{ id: before.id, folder: 'Bio' }]);
  expect(units()).toEqual(before.units);
});

it('follows a renamed unit by the part that can be read', () => {
  sync({ Biology: { Enzymes: ['a.pdf', 'week 2/b.pdf', 'week 2/c.pdf'] } });
  const before = [ids().Enzymes, materials()];
  syncLibrary(db, {
    courses: [{ folder: 'Biology', units: [{ folder: 'Proteins', files: [file('a.pdf')], unreadable: ['week 2'] }] }],
    looseFiles: 0,
  });
  expect([ids().Proteins, materials()]).toEqual(before);
});

it('waits with a partly unreadable unit that could be one that vanished, until it can be read', () => {
  sync({ Biology: { Enzymes: ['a.pdf', 'week 2/b.pdf', 'week 2/c.pdf'] } });
  const [{ id }] = units();
  const partly = (folder: string, files: FoundFile[], unreadable: string[]): Found => ({
    courses: [{ folder: 'Biology', units: [{ folder, files, unreadable }] }],
    looseFiles: 0,
  });
  syncLibrary(db, partly('Proteins', [file('a.pdf', 99)], ['week 2']));
  expect(units()).toMatchObject([{ id, folder: 'Enzymes', missing: 1 }]);
  sync({ Biology: { Proteins: [file('a.pdf', 99), 'week 2/b.pdf', 'week 2/c.pdf'] } });
  expect(units()).toMatchObject([{ id, folder: 'Proteins', missing: 0 }]);
  // One that cannot be it is simply new.
  sync({ Biology: {} });
  syncLibrary(db, partly('Cells', [file('z.pdf')], ['locked.pdf']));
  expect(units()).toMatchObject([{ id, missing: 1 }, { folder: 'Cells', missing: 0 }]);
});

it('follows a renamed course with a folder that cannot be read, and adds no unit twice', () => {
  sync({ Biology: { Enzymes: ['a.pdf'], Cells: ['c.pdf', 'd.pdf'] } });
  const before = [courses()[0].id, units()];
  const found: Found = tree({ Bio: { Enzymes: ['a.pdf'] } });
  found.courses[0].units.push({ folder: 'Cells', files: [], unreadable: [''] });
  syncLibrary(db, found);
  expect(courses()).toMatchObject([{ id: before[0], folder: 'Bio' }]);
  expect([courses()[0].id, units()]).toEqual(before);
});

it('waits with an unreadable course that could be one that vanished, until it can be read', () => {
  sync({ Biology: { Enzymes: ['a.pdf'], Cells: ['c.pdf', 'd.pdf'] } });
  const before = [courses()[0].id, units()];
  for (const found of [
    { folder: 'Bio', units: [], unreadable: true as const },
    { folder: 'Bio', units: [{ folder: 'Enzymes', files: [file('a.pdf', 99)] }, { folder: 'Cells', files: [], unreadable: [''] }] },
  ]) {
    syncLibrary(db, { courses: [found], looseFiles: 0 });
    expect(courses()).toMatchObject([{ id: before[0], folder: 'Biology' }]);
    expect(units()).toHaveLength(2);
  }
  sync({ Bio: { Enzymes: ['a.pdf'], Cells: ['c.pdf', 'd.pdf'] } });
  expect(courses()).toMatchObject([{ folder: 'Bio' }]);
  expect([courses()[0].id, units()]).toEqual(before);
});

it('keeps the id and kind of files when only capitals in their names change', () => {
  sync({ Biology: { Enzymes: [file('week 2/a.pdf', 5, 5), file('week 2/b.pdf', 5, 5)] } });
  setKind('week 2/a.pdf', 'reading');
  const before = materials();
  sync({ Biology: { Enzymes: [file('Week 2/A.pdf', 5, 5), file('Week 2/b.pdf', 6, 6)] } });
  expect(materials()).toEqual([{ ...before[0], path: 'Week 2/A.pdf' }, { ...before[1], path: 'Week 2/b.pdf' }]);
  expect(db.all('SELECT bytes FROM material ORDER BY path')).toEqual([{ bytes: 5 }, { bytes: 6 }]);
});

/** Each unit as course/unit, with its id. */
const places = () =>
  Object.fromEntries(units().map((u) => [`${courses().find((c) => c.id === u.course_id)!.folder}/${u.folder}`, u.id]));

it('follows a unit moved to another course, with its name, files and labs', () => {
  sync({ Biology: { Cells: ['c.pdf'], Enzymes: ['notes.pdf', 'Lab.docx'] }, Chemistry: { Atoms: ['aa.pdf'], Bonds: [] } });
  const before = places();
  const id = before['Biology/Enzymes'];
  db.run(`UPDATE unit SET name = 'Enzymes: part 1' WHERE id = ?`, [id]);
  db.run(`INSERT INTO lab VALUES('l', NULL, ?, 'Lab', '{}', 'own', NULL, '', '')`, [id]);
  setKind('notes.pdf', 'reading');
  const moved = { Biology: { Cells: ['c.pdf'] }, Chemistry: { Atoms: ['aa.pdf'], Bonds: [], Enzymes: ['notes.pdf', 'Lab.docx'] } };
  sync(moved);
  expect(places()).toEqual({
    'Biology/Cells': before['Biology/Cells'],
    'Chemistry/Atoms': before['Chemistry/Atoms'],
    'Chemistry/Bonds': before['Chemistry/Bonds'],
    'Chemistry/Enzymes': id,
  });
  expect(unit('Enzymes')).toMatchObject({ name: 'Enzymes: part 1', missing: 0, position: 2 });
  expect(db.get('SELECT unit_id FROM lab')).toEqual({ unit_id: id });
  expect(kind('notes.pdf')).toBe('reading');
  expect(sync(moved)).toBe(false);
});

it.each([['gone', {}], ['still there', { 'Old stuff': {} }]])('follows units sorted into new courses, the old one %s', (_, old) => {
  sync({ 'Old stuff': { Cells: ['c.pdf'], Atoms: ['aa.pdf'], Enzymes: ['eee.pdf'] } });
  const before = ids();
  const sorted = { ...old, Biology: { Cells: ['c.pdf'], Enzymes: ['eee.pdf'] }, Chemistry: { Atoms: ['aa.pdf'] } };
  sync(sorted);
  expect(places()).toEqual({
    'Biology/Cells': before.Cells, 'Biology/Enzymes': before.Enzymes, 'Chemistry/Atoms': before.Atoms,
  });
  expect(units().every((u) => u.missing === 0)).toBe(true);
  expect(courses().map((c) => c.folder).sort()).toEqual([...Object.keys(old), 'Biology', 'Chemistry'].sort());
  expect(sync(sorted)).toBe(false);
});

it('removes a course that is gone only after its last units have moved out', () => {
  // Two courses claim it, or neither does, so it is not taken for a renamed one.
  sync({ 'Old stuff': { Cells: ['c.pdf'], Atoms: ['aa.pdf'] } });
  const before = ids();
  const old = courses()[0].id;
  sync({ Biology: { Cells: ['c.pdf'] }, Chemistry: { Atoms: ['aa.pdf'] } });
  expect(courses().map((c) => c.folder)).toEqual(['Biology', 'Chemistry']);
  expect(courses().map((c) => c.id)).not.toContain(old);
  expect(places()).toEqual({ 'Biology/Cells': before.Cells, 'Chemistry/Atoms': before.Atoms });
});

it('follows units that were moved and renamed at once, one into a place that another has just left', () => {
  sync({ A: { One: ['a.pdf'], Two: ['bb.pdf'], Keep: ['k.pdf'] }, B: { One: ['ccc.pdf'], Two: ['dddd.pdf'], Keep: ['kk.pdf'] } });
  const before = places();
  sync({ A: { Five: ['dddd.pdf'], Keep: ['k.pdf'] }, B: { One: ['a.pdf'], Three: ['ccc.pdf'], Four: ['bb.pdf'], Keep: ['kk.pdf'] } });
  expect(places()).toEqual({
    'A/Keep': before['A/Keep'], 'B/Keep': before['B/Keep'],
    'A/Five': before['B/Two'], 'B/One': before['A/One'], 'B/Three': before['B/One'], 'B/Four': before['A/Two'],
  });
  expect(unit('Five').name).toBe('Five');
  expect(units().every((u) => u.missing === 0)).toBe(true);
});

it('does not guess between courses, and takes an empty unit for no other', () => {
  sync({ A: { One: ['a.pdf'], Empty: [], Keep: ['k.pdf'] }, B: {}, C: {} });
  const before = places();
  syncLive({ A: { Keep: ['k.pdf'] }, B: { One: ['a.pdf'], Empty: [] }, C: { One: ['a.pdf'] } });
  expect(units().filter((u) => u.missing).map((u) => u.id)).toEqual([before['A/One'], before['A/Empty']]);
  expect(units()).toHaveLength(6);
});

it('waits with an unreadable unit that could be one from another course', () => {
  sync({ A: { One: ['a.pdf'], Keep: ['k.pdf'] }, B: {} });
  const before = places();
  const found = tree({ A: { Keep: ['k.pdf'] }, B: {} });
  found.courses[1].units.push({ folder: 'One', files: [], unreadable: [''] });
  syncLibrary(db, found);
  expect(units()).toHaveLength(2);
  sync({ A: { Keep: ['k.pdf'] }, B: { One: ['a.pdf'] } });
  expect(places()).toEqual({ 'A/Keep': before['A/Keep'], 'B/One': before['A/One'] });
});

it('keeps every folder name its own, and comes to rest, whatever moves', () => {
  let seed = 7;
  const below = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  const some = <T>(all: T[]) => all.filter(() => below(2) === 0);
  for (let round = 0; round < 400; round++) {
    if (round % 8 === 0) db.run('DELETE FROM course');
    const found: Found = {
      courses: some(['A', 'a', 'B', 'C']).map((folder) => ({
        folder,
        units: some(['1', '2', '3', 'x', 'X']).map((unit): FoundUnit => {
          const files = some(['p', 'qq', 'rrr', 's/t']).map((f) => file(f));
          if (below(6) > 0) return { folder: unit, files };
          if (below(2) === 0) return { folder: unit, files: [], unreadable: [''] };
          return { folder: unit, files: files.filter(({ path }) => path !== 's/t'), unreadable: ['s'] };
        }),
        ...(below(12) === 0 && { units: [], unreadable: true as const }),
      })),
      looseFiles: 0,
    };
    const had = units().map((u) => u.id);
    syncLibrary(db, found, { followEmpty: below(2) === 0 }); // throws if two ever have one name
    expect(units().map((u) => u.id)).toEqual(expect.arrayContaining(had));
    // What is settled now can leave no doubt about a folder that had to wait, so a few more can be needed.
    for (let again = 0; again < 4; again++) syncLibrary(db, found);
    expect(planSync(db, found), `round ${round}`).toEqual([]);
  }
}, 30_000); // a few seconds of work, and more on a busy machine

it('leaves the id with the name when most files are moved out into a new folder', () => {
  const all = Array.from({ length: 50 }, (_, i) => file(`${i}.pdf`, 100 + i, 100 + i));
  sync({ Biology: { 'Old stuff': all } });
  const before = ids();
  setKind('3.pdf', 'reading');
  sync({ Biology: { 'Old stuff': all.slice(30), Enzymes: all.slice(0, 30) } });
  expect(units()).toMatchObject([{ id: before['Old stuff'], folder: 'Old stuff', missing: 0 }, { folder: 'Enzymes', missing: 0 }]);
  expect(materials()).toHaveLength(50);
  expect(kind('3.pdf')).toBe('other'); // guessed anew

  // And when the rest follows, into another.
  sync({ Biology: { 'Old stuff': [], Enzymes: all.slice(0, 30), Cells: all.slice(30) } });
  expect(ids()).toMatchObject(before);
  expect(units().map((u) => [u.folder, u.missing])).toEqual([['Old stuff', 0], ['Enzymes', 0], ['Cells', 0]]);
});

it('leaves the id with the name of a course, too', () => {
  const some = (from: string) => ['1', '2', '3'].map((n) => `${from}${n}.pdf`);
  sync({ Old: { A: some('a'), B: some('bb'), C: some('ccc') } });
  const [{ id }] = courses();
  const before = ids();
  sync({ Old: { C: some('ccc') }, New: { A: some('a'), B: some('bb') } });
  expect(courses()).toMatchObject([{ id, folder: 'Old' }, { folder: 'New' }]);
  expect(ids().C).toBe(before.C);
  sync({ Old: {}, New: { A: some('a'), B: some('bb') }, Newer: { C: some('ccc') } });
  expect(courses()).toMatchObject([{ id, folder: 'Old' }, { folder: 'New' }, { folder: 'Newer' }]);
});

it('still follows a unit when other files are now under its old name', () => {
  sync({ Biology: { 'Unit 3': ['a.pdf', 'b.pdf', 'c.pdf'], 'Unit 4': ['dd.pdf', 'ee.pdf', 'ff.pdf'] } });
  const before = ids();
  // One file stayed behind, which is not enough to keep the name.
  sync({ Biology: { 'Unit 4': ['a.pdf', 'b.pdf', 'new.pdf', 'dd.pdf'], 'Unit 5': ['ee.pdf', 'ff.pdf', 'newer.pdf'] } });
  expect(ids()).toEqual({ 'Unit 4': before['Unit 3'], 'Unit 5': before['Unit 4'] });
});

it('loses no unit, name or kind, however whole units are moved and renamed', () => {
  let seed = 11;
  const below = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  const folders = ['1', '2', '3', '4', '5', '6', '7', '8'];
  const disk = folders.map((folder, i) => ({ course: 'AB'[i % 2], folder, files: [file(`${i}.pdf`, 10 + i), file(`${i}.docx`, 50 + i)] }));
  const look = () => {
    const now: Record<string, Record<string, Files>> = { A: {}, B: {}, C: {}, D: {} };
    for (const { course, folder, files } of disk) now[course][folder] = files;
    return now;
  };
  sync(look());
  const idOf = (i: number) => db.get<{ unit_id: string }>('SELECT unit_id FROM material WHERE path = ?', [`${i}.pdf`])!.unit_id;
  const before = disk.map((_, i) => idOf(i));
  let moved = 0;
  for (let round = 0; round < 300; round++) {
    const start = structuredClone(disk);
    for (let moves = below(4); moves >= 0; moves--) {
      const one = disk[below(disk.length)];
      const other = disk[below(disk.length)];
      if (below(2) === 0) {
        [one.course, one.folder, other.course, other.folder] = [other.course, other.folder, one.course, one.folder];
      } else {
        const to = { course: 'ABCD'[below(4)], folder: folders[below(8)] };
        if (!disk.some((d) => d.course === to.course && d.folder === to.folder)) Object.assign(one, to);
      }
    }
    // In the place of a unit that was there, one from another course is taken for the old one with new files.
    const unclear = disk.some((d, i) => d.course !== start[i].course && start.some((s) => s.course === d.course && s.folder === d.folder));
    if (unclear) {
      disk.splice(0, disk.length, ...start);
      continue;
    }
    moved += disk.filter((d, i) => d.course !== start[i].course).length;
    sync(look());
    expect(disk.map((_, i) => idOf(i)), `round ${round}`).toEqual(before);
    expect(places(), `round ${round}`).toEqual(Object.fromEntries(disk.map((d, i) => [`${d.course}/${d.folder}`, before[i]])));
    expect(sync(look())).toBe(false);
  }
  expect(moved).toBeGreaterThan(100);
});

const locked = (folder: string): FoundUnit => ({ folder, files: [], unreadable: [''] });
const inBiology = (...found: FoundUnit[]): Found => ({ courses: [{ folder: 'Biology', units: found }], looseFiles: 0 });
const holding = (folder: string, ...files: string[]): FoundUnit => ({ folder, files: files.map((f) => file(f)) });

it('still follows units that were shifted or swapped onto a folder that cannot be read just then', () => {
  sync({ Biology: { 'Unit 3': ['a.pdf'], 'Unit 4': ['bb.pdf'] } });
  const before = ids();
  syncLibrary(db, inBiology(locked('Unit 4'), holding('Unit 5', 'bb.pdf')));
  expect(unit('Unit 5').id).toBe(before['Unit 4']);
  expect(units()).toHaveLength(2);
  sync({ Biology: { 'Unit 4': ['a.pdf'], 'Unit 5': ['bb.pdf'] } });
  expect(ids()).toEqual({ 'Unit 4': before['Unit 3'], 'Unit 5': before['Unit 4'] });

  syncLibrary(db, inBiology(locked('Unit 4'), holding('Unit 5', 'a.pdf')));
  sync({ Biology: { 'Unit 4': ['bb.pdf'], 'Unit 5': ['a.pdf'] } });
  expect(ids()).toEqual({ 'Unit 5': before['Unit 3'], 'Unit 4': before['Unit 4'] });
  expect(units().every((u) => u.missing === 0)).toBe(true);
});

it('still follows courses that were shifted or swapped onto a folder that cannot be read just then', () => {
  const courseIds = () => Object.fromEntries(courses().map((c) => [c.folder, c.id]));
  const withLocked = (folder: string, rest: Parameters<typeof tree>[0]): Found => {
    const found = tree(rest);
    found.courses.unshift({ folder, units: [], unreadable: true });
    return found;
  };
  sync({ X: { One: ['a.pdf'] }, Y: { Two: ['bb.pdf'] } });
  const before = { ...courseIds() };
  const unitsBefore = ids();
  syncLibrary(db, withLocked('Y', { Z: { Two: ['bb.pdf'] } }));
  expect(courseIds().Z).toBe(before.Y);
  sync({ Y: { One: ['a.pdf'] }, Z: { Two: ['bb.pdf'] } });
  expect(courseIds()).toEqual({ Y: before.X, Z: before.Y });

  syncLibrary(db, withLocked('Y', { Z: { One: ['a.pdf'] } }));
  sync({ Y: { Two: ['bb.pdf'] }, Z: { One: ['a.pdf'] } });
  expect(courseIds()).toEqual({ Z: before.X, Y: before.Y });
  expect(ids()).toEqual(unitsBefore);
  expect(units().every((u) => u.missing === 0)).toBe(true);
});

it('does not take a folder for an empty one when something in it cannot be read', () => {
  sync({ Biology: { 'Unit 3': ['a.pdf'], 'Unit 4': ['bb.pdf', 'cc.pdf'] } });
  const before = ids();
  syncLibrary(db, inBiology({ folder: 'Unit 4', files: [], unreadable: ['a.pdf'] }, holding('Unit 5', 'bb.pdf', 'cc.pdf')));
  sync({ Biology: { 'Unit 4': ['a.pdf'], 'Unit 5': ['bb.pdf', 'cc.pdf'] } });
  expect(ids()).toEqual({ 'Unit 4': before['Unit 3'], 'Unit 5': before['Unit 4'] });
});

it('leaves the id with the name when what was not moved out cannot be read', () => {
  sync({ Biology: { 'Old stuff': ['a.pdf', 'bb.pdf', 'week 2/c.pdf'] } });
  const before = ids();
  syncLibrary(db, inBiology({ folder: 'Old stuff', files: [], unreadable: ['week 2'] }, holding('Enzymes', 'a.pdf', 'bb.pdf')));
  expect(ids()).toMatchObject(before);
  expect(paths()).toEqual(['a.pdf', 'bb.pdf', 'week 2/c.pdf']);
});

it('has every unit right again once all can be read, whatever was renamed meanwhile', () => {
  let seed = 5;
  const below = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  const names = ['1', '2', '3', '4', '5', '6', '7'];
  const owners = ['a', 'bb', 'ccc', 'dddd', 'eeeee'];
  let place = owners.map((_, i) => names[i]);
  const look = (hide: boolean) =>
    inBiology(...owners.map((o, i) => (hide && below(3) === 0 ? locked(place[i]) : holding(place[i], `${o}.pdf`, `${o}.docx`))));
  syncLibrary(db, look(false));
  const before = place.map((name) => unit(name).id);
  for (let round = 0; round < 200; round++) {
    const left = [...names];
    if (below(2) === 0) place = owners.map(() => left.splice(below(left.length), 1)[0]);
    syncLibrary(db, look(true));
    syncLibrary(db, look(false));
    expect(ids(), `round ${round}`).toEqual(Object.fromEntries(place.map((name, i) => [name, before[i]])));
  }
});
