import { describe, expect, it } from 'vitest';
import { amount, dilution, molar, percentVolume, percentWeight, totalMl } from './solutions';

const batch = { mlPerGroup: 50, groups: 8, sections: 5, sparePercent: 10 };

it('makes the four kinds', () => {
  expect(totalMl(batch)).toBe(2200);
  expect(dilution(3, 1.5, batch).lines).toEqual(['Measure 1.1 L of the 3 stock.', 'Add 1.1 L of water to make 2.2 L.']);
  expect(percentWeight(0.9, batch).lines).toEqual([
    'Weigh 19.8 g of the solid.',
    'Dissolve it in less water than you need, then add water to 2.2 L.',
  ]);
  expect(percentVolume(70, batch).lines).toEqual(['Measure 1.54 L of the liquid.', 'Then add water to 2.2 L.']);
  expect(molar(1, 58.44, batch).lines).toEqual([
    'Weigh 128.57 g of the solid.',
    'Dissolve it in less water than you need, then add water to 2.2 L.',
  ]);
  expect(molar(1, 58.44, batch).totalMl).toBe(2200);
});

it('prints the unit of a dilution after the stock', () => {
  expect(dilution(3, 1.5, batch, '%').lines[0]).toBe('Measure 1.1 L of the 3% stock.');
  expect(dilution(3, 1.5, batch, 'M').lines[0]).toBe('Measure 1.1 L of the 3 M stock.');
});

it('adds no water when nothing has to be diluted', () => {
  expect(dilution(3, 3, batch, '%').lines).toEqual([
    'Measure 2.2 L of the 3% stock.',
    'It is already the strength you want, so add no water.',
  ]);
  expect(percentVolume(100, batch).lines).toEqual([
    'Measure 2.2 L of the liquid.',
    'That is all of it, so add no water.',
  ]);
});

it('writes amounts with at most two decimals, and large ones in L and kg', () => {
  expect(amount(50, 'mL')).toBe('50 mL');
  expect(amount(999.99, 'mL')).toBe('999.99 mL');
  expect(amount(999.999, 'mL')).toBe('1 L');
  expect(amount(1000, 'mL')).toBe('1 L');
  expect(amount(1545, 'mL')).toBe('1.55 L');
  expect(amount(2200.0000000000005, 'mL')).toBe('2.2 L');
  expect(amount(1.005, 'g')).toBe('1.01 g');
  expect(amount(1500, 'g')).toBe('1.5 kg');
});

describe('refuses what cannot be made', () => {
  it('a stock weaker than the target', () => {
    expect(() => dilution(3, 5, batch)).toThrow('The stock is weaker than what you want to make.');
  });

  it.each([
    ['blank', NaN, 'with a number.'],
    ['too large to count', Infinity, 'with a number.'],
    ['zero', 0, 'must be more than 0.'],
    ['negative', -1, 'must be more than 0.'],
  ])('a %s field', (_, value, end) => {
    expect(() => dilution(value, 1, batch)).toThrow(end);
    expect(() => dilution(3, value, batch)).toThrow(end);
    expect(() => percentWeight(value, batch)).toThrow(end);
    expect(() => percentVolume(value, batch)).toThrow(end);
    expect(() => molar(value, 58.44, batch)).toThrow(end);
    expect(() => molar(1, value, batch)).toThrow(end);
    expect(() => totalMl({ ...batch, mlPerGroup: value })).toThrow(end);
  });

  it('groups and sections that are not whole numbers of 1 or more', () => {
    for (const value of [0, -2, 1.5]) {
      expect(() => totalMl({ ...batch, groups: value })).toThrow('groups in each section must be a whole number');
      expect(() => totalMl({ ...batch, sections: value })).toThrow('The number of class sections must be a whole number');
    }
    expect(() => totalMl({ ...batch, groups: NaN })).toThrow('with a number.');
  });

  it('a negative spare, but not none', () => {
    expect(totalMl({ ...batch, sparePercent: 0 })).toBe(2000);
    expect(() => totalMl({ ...batch, sparePercent: -1 })).toThrow('The spare, in percent, cannot be less than 0.');
    expect(() => totalMl({ ...batch, sparePercent: NaN })).toThrow('Fill in the spare, in percent, with a number.');
  });

  it('numbers too large to add up', () => {
    expect(() => totalMl({ ...batch, mlPerGroup: 1e308 })).toThrow('too large');
    expect(() => molar(1e308, 1e308, batch)).toThrow('too large');
  });

  it('a percent above 100', () => {
    expect(() => percentVolume(101, batch)).toThrow('cannot be more than 100');
    expect(() => dilution(101, 50, batch, '%')).toThrow('cannot be more than 100');
    expect(dilution(12, 6, batch, 'M').lines[0]).toBe('Measure 1.1 L of the 12 M stock.');
  });

  it('an amount that two decimals would put more than 5% out', () => {
    // In 100 mL the grams are the percent.
    const hundred = { mlPerGroup: 100, groups: 1, sections: 1, sparePercent: 0 };
    const grams = (value: number) => percentWeight(value, hundred).lines[0];
    expect(grams(0.0953)).toBe('Weigh 0.1 g of the solid.'); // 4.9% over
    expect(() => grams(0.0952)).toThrow('too small to measure'); // 5.04% over
    expect(grams(0.0944)).toBe('Weigh 0.09 g of the solid.'); // 4.7% under
    expect(() => grams(0.0949)).toThrow('too small to measure'); // 5.2% under
    expect(() => grams(0.005)).toThrow('too small to measure');
    expect(() => grams(0.0149)).toThrow('too small to measure');
  });

  it('an amount that would be written as 0', () => {
    const one = { mlPerGroup: 1, groups: 1, sections: 1, sparePercent: 0 };
    const small = 'too small to measure';
    expect(() => percentWeight(0.1, one)).toThrow(small);
    expect(() => percentVolume(0.1, one)).toThrow(small);
    expect(() => molar(0.00001, 58.44, one)).toThrow(small);
    expect(() => dilution(3, 0.001, one)).toThrow(small);
    expect(() => dilution(3, 2.999, one)).toThrow(small); // the water
    expect(() => dilution(3, 3, { ...one, mlPerGroup: 0.001 })).toThrow(small);
  });
});
