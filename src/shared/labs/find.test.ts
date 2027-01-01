import { expect, it } from 'vitest';
import type { LabSummary } from '../contract/labs';
import { byName, distinctNames, findLabs, sameName } from './find';

const lab = (title: string, rest: Partial<LabSummary> = {}): LabSummary => ({
  id: title,
  title,
  topic: '',
  drivingQuestion: '',
  periods: { min: 1, max: 1 },
  costPerGroup: null,
  equipment: [],
  unitId: null,
  unitName: null,
  verified: true,
  safetyDone: 0,
  ...rest,
});

type Filter = Partial<Parameters<typeof findLabs>[1]>;
const find = (labs: LabSummary[], filter: Filter) => findLabs(labs, { owned: new Set(), ...filter });
const titles = (labs: LabSummary[], filter: Filter) => find(labs, filter).map((found) => found.lab.title);

// An accent can be stored as one sign or as two.
const JOINED = 'Éprouvette';
const SPLIT = 'e\u0301prouvette';

it('keeps every lab, in its order, without a filter', () => {
  expect(titles([lab('B'), lab('A'), lab('C')], {})).toEqual(['B', 'A', 'C']);
});

it('filters by unit', () => {
  expect(titles([lab('A', { unitId: 'u1' }), lab('B', { unitId: 'u2' }), lab('C')], { unitId: 'u1' })).toEqual(['A']);
});

it('filters by topic, whatever the case and the spaces at the ends', () => {
  const labs = [lab('A', { topic: 'Enzymes' }), lab('B', { topic: 'DNA' }), lab('C', { topic: ' enzymes' }), lab('D')];
  expect(titles(labs, { topic: 'ENZYMES ' })).toEqual(['A', 'C']);
});

it('compares the class periods with the fewest the lab can take', () => {
  const labs = [lab('A', { periods: { min: 1, max: 3 } }), lab('B', { periods: { min: 2, max: 2 } })];
  expect(titles(labs, { maxPeriods: 1 })).toEqual(['A']);
  expect(titles(labs, { maxPeriods: 2 })).toEqual(['A', 'B']);
});

it('filters by cost, and keeps a lab whose cost is not known', () => {
  const labs = [lab('Free', { costPerGroup: 0 }), lab('A', { costPerGroup: 2 }), lab('B', { costPerGroup: 2.01 }), lab('C')];
  expect(titles(labs, { maxCost: 2 })).toEqual(['Free', 'A', 'C']);
  expect(titles(labs, { maxCost: 0 })).toEqual(['Free', 'C']);
});

it('says what is missing, and leaves those labs out only if asked', () => {
  const labs = [lab('A', { equipment: ['Tray', 'Hot plate', 'Timer'] }), lab('B', { equipment: ['Timer'] }), lab('C')];
  const owned = new Set(['Timer']);
  expect(find(labs, { owned }).map(({ missing }) => missing)).toEqual([['Tray', 'Hot plate'], [], []]);
  expect(find(labs, { owned, onlyOwned: true })).toEqual([
    { lab: labs[1], missing: [] },
    { lab: labs[2], missing: [] },
  ]);
});

it('compares equipment without regard to case, spaces at the ends or how accents are stored', () => {
  const labs = [lab('A', { equipment: ['hot PLATE ', JOINED] })];
  expect(find(labs, { owned: new Set([' Hot plate', SPLIT]) })[0]!.missing).toEqual([]);
  expect(find(labs, { owned: new Set(['Hot plates', 'Eprouvette']) })[0]!.missing).toEqual(['hot PLATE', JOINED]);
});

it('names a missing thing once, and never a row without a name', () => {
  const labs = [lab('A', { equipment: ['Tray', '', ' tray', ' '] }), lab('B', { equipment: [''] })];
  expect(find(labs, {})[0]!.missing).toEqual(['Tray']);
  expect(titles(labs, { onlyOwned: true })).toEqual(['B']);
});

it('filters by several things at once', () => {
  const labs = [
    lab('A', { topic: 'DNA', costPerGroup: 1 }),
    lab('B', { topic: 'DNA', costPerGroup: 5 }),
    lab('C', { topic: 'Cells', costPerGroup: 1 }),
  ];
  expect(titles(labs, { topic: 'dna', maxCost: 2 })).toEqual(['A']);
  expect(titles(labs, { topic: 'dna', maxCost: 2, maxPeriods: 1, unitId: 'u' })).toEqual([]);
});

it('lists a name once, as it was first written', () => {
  expect(distinctNames([' Hot plate', 'hot plate', '', JOINED, SPLIT, 'Tray'])).toEqual(['Hot plate', JOINED, 'Tray']);
  expect(sameName(JOINED, ` ${SPLIT} `)).toBe(true);
  expect(sameName('Tray', 'Trays')).toBe(false);
});

it('sorts names the way she reads them', () => {
  expect(['250 mL beaker', 'tray', '10 mL cylinder', 'Ruler', 'éprouvette', 'Funnel'].sort(byName)).toEqual([
    '10 mL cylinder', '250 mL beaker', 'éprouvette', 'Funnel', 'Ruler', 'tray',
  ]);
});
