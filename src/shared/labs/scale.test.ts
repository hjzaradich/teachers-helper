import { expect, it } from 'vitest';
import type { LabContent } from '../content-formats';
import { blankLab } from '../lab-record';
import { equipmentFor, runSizeSchema, scaleMaterials, type RunSize } from './scale';

type Material = LabContent['materials'][number];

const m = (name: string, amount: number, unit: Material['unit'], per: Material['per']): Material => ({
  name, amount, unit, per, sds: false, note: '',
});
const scale = (materials: Material[], run: RunSize) => scaleMaterials({ ...blankLab('x'), materials }, run);
const texts = (materials: Material[], run: RunSize) => scale(materials, run).map(({ text }) => text);
const withEquipment = (items: [string, number][]): LabContent => ({
  ...blankLab('x'),
  equipment: items.map(([name, perGroup]) => ({ name, perGroup, note: '' })),
});

const run = { sections: 5, groupsPerSection: 8, sparePercent: 10 };
const once = { sections: 1, groupsPerSection: 1, sparePercent: 0 };
const one = (amount: number, unit: Material['unit']) => texts([m('x', amount, unit, 'group')], once)[0];

it('scales by group, section and run, with spare', () => {
  expect(texts([m('Peroxide', 50, 'mL', 'group'), m('Potato', 0.25, 'each', 'group'), m('Ice', 500, 'g', 'section'), m('Soap', 30, 'mL', 'run')], run)).toEqual(['2.2 L', '11', '2.75 kg', '33 mL']);
});

it('shares equipment within a section', () => {
  expect(equipmentFor(withEquipment([['Hot plate', 0.125], ['Tray', 1]]), 9).map((e) => e.count)).toEqual([2, 9]);
  expect(equipmentFor(withEquipment([['Hot plate', 0.125]]), 8).map((e) => e.count)).toEqual([1]);
});

it('does not round up because of how computers add', () => {
  expect(texts([m('Egg', 1, 'each', 'group')], { sections: 1, groupsPerSection: 20, sparePercent: 10 })).toEqual(['22']);
  // 0.1 * 30 is 3.0000000000000004 here, and 1.1 * 3 is 3.3000000000000003.
  expect(equipmentFor(withEquipment([['Balance', 0.1]]), 30)[0]!.count).toBe(3);
  expect(texts([m('Salt', 1, 'g', 'group')], { sections: 1, groupsPerSection: 3, sparePercent: 10 })).toEqual(['3.3 g']);
});

it('passes on the name, the note and the Safety Data Sheet warning', () => {
  expect(scale([{ ...m('Peroxide', 30, 'mL', 'group'), sds: true, note: 'Only 3%.' }], run)).toEqual([
    { name: 'Peroxide', total: 1320, text: '1.32 L', note: 'Only 3%.', sds: true },
  ]);
  expect(scale([m('Cup', 0.3, 'each', 'group')], once)[0]!.total).toBe(1);
});

it.each([
  [999, 'mL', '999 mL'],
  [1000, 'mL', '1 L'],
  [1000, 'g', '1 kg'],
  [999.5, 'g', '1 kg'], // not "1,000 g"
  [1001, 'mL', '1.01 L'],
  [12_341, 'g', '12.4 kg'],
  [4.0001, 'g', '4.01 g'],
  [0.0123, 'g', '0.0123 g'],
  [0.00001234, 'g', '0.0000124 g'],
  [1e-12, 'g', '0.000000000001 g'],
  [1234.5, 'cm', '1,235 cm'],
  [1, 'drop', '1 drop'],
  [1320, 'drop', '1,320 drops'],
  [8.8, 'cup', '8.8 cups'],
  [0.5, 'cup', '0.5 cup'],
  [1.5, 'tbsp', '1.5 tbsp'],
  [1e-12, 'each', '1'],
] as const)('reads %s %s as %s, which is never too little', (amount, unit, text) => {
  expect(one(amount, unit)).toBe(text);
});

it('takes only a run that a school day could hold', () => {
  const fits = (change: Partial<RunSize>) => runSizeSchema.safeParse({ ...run, ...change }).success;
  for (const change of [{ sections: 1 }, { sections: 20 }, { groupsPerSection: 1 }, { groupsPerSection: 30 }, { sparePercent: 0 }, { sparePercent: 100 }]) {
    expect(fits(change), JSON.stringify(change)).toBe(true);
  }
  for (const change of [{ sections: 0 }, { sections: 21 }, { sections: 1.5 }, { groupsPerSection: 0 }, { groupsPerSection: 31 }, { sparePercent: -1 }, { sparePercent: 101 }, { sparePercent: NaN }]) {
    expect(fits(change), JSON.stringify(change)).toBe(false);
  }
});
