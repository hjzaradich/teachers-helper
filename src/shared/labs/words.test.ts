import { expect, it } from 'vitest';
import { amountText, costText, daysBeforeText, labLabels, longDate, periodsText, runLabels } from './words';

it('writes amounts the way they are read', () => {
  const text = (amount: number, unit: Parameters<typeof amountText>[0]['unit']) => amountText({ amount, unit });
  expect(text(30, 'mL')).toBe('30 mL');
  expect(text(5, 'each')).toBe('5');
  expect(text(5, 'drop')).toBe('5 drops');
  expect(text(1, 'drop')).toBe('1 drop');
  expect(text(0.5, 'cup')).toBe('0.5 cup');
  expect(text(2, 'cup')).toBe('2 cups');
});

it('writes class periods, costs and lead times', () => {
  expect(periodsText({ min: 1, max: 1 })).toBe('1 class period');
  expect(periodsText({ min: 3, max: 3 })).toBe('3 class periods');
  expect(periodsText({ min: 1, max: 2 })).toBe('1 to 2 class periods');
  expect(costText(0.75)).toBe('$0.75');
  expect(costText(4)).toBe('$4.00');
  expect(costText(null)).toBe('not known');
  expect([0, 1, 7].map(daysBeforeText)).toEqual(['On the day', '1 day before', '7 days before']);
});

it('writes a day out, with the year only if it is another one', () => {
  expect(longDate('2027-01-14', '2027-12-31')).toBe('Thursday, January 14');
  expect(longDate('2028-01-14', '2027-12-31')).toBe('Friday, January 14, 2028');
  expect(longDate('2027-01-14')).toBe('Thursday, January 14, 2027');
});

it('gives every lab a label of its own, also with equal titles', () => {
  const labels = labLabels([
    { id: 'a', title: 'Osmosis' },
    { id: 'b', title: 'Osmosis (2)' },
    { id: 'c', title: 'osmosis' },
    { id: 'd', title: 'Osmosis' },
  ]);
  expect([...labels]).toEqual([
    ['a', 'Open lab: Osmosis'],
    ['b', 'Open lab: Osmosis (2)'],
    ['c', 'Open lab: osmosis (3)'],
    ['d', 'Open lab: Osmosis (4)'],
  ]);
});

it('tells runs on one day apart, by their size and then by a number', () => {
  const size = { sections: 1, groupsPerSection: 8 };
  const labels = runLabels(
    [
      { id: 'a', date: '2027-01-14', ...size },
      { id: 'b', date: '2027-01-15', ...size },
      { id: 'c', date: '2027-01-15', sections: 5, groupsPerSection: 1 },
      { id: 'd', date: '2027-01-15', ...size },
    ],
    '2027-01-08',
  );
  expect([...labels]).toEqual([
    ['a', 'Thursday, January 14'],
    ['b', 'Friday, January 15 (1 section, 8 groups in each, run 1)'],
    ['c', 'Friday, January 15 (5 sections, 1 group in each)'],
    ['d', 'Friday, January 15 (1 section, 8 groups in each, run 2)'],
  ]);
});
