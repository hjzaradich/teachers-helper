// Recipes for the solutions a lab needs. A thing that cannot be made is refused with a plain Error,
// whose sentence the calculator shows in place of a recipe.

export type Recipe = { totalMl: number; lines: string[] };
export type Batch = { mlPerGroup: number; groups: number; sections: number; sparePercent: number };

/** What the two strengths of a dilution are measured in. It is the same for both. */
export type DilutionUnit = '' | '%' | 'M';

const TOO_SMALL = 'An amount here is too small to measure. Make more, or make a stronger solution first and dilute it.';

/** Takes off what floating point adds, so that 2200.0000000000005 is 2200. */
const round = (value: number) => Number(value.toFixed(9));

/** Half goes up, also where floating point holds 1.005 as a hair less. */
const twoDecimals = (value: number) => Math.round(Number((value * 100).toFixed(7))) / 100;

/** At most 2 decimals, in L from 1000 mL and in kg from 1000 g. */
export function amount(value: number, unit: 'mL' | 'g'): string {
  const small = twoDecimals(round(value));
  if (small < 1000) return `${small} ${unit}`;
  return `${twoDecimals(round(value / 1000))} ${unit === 'mL' ? 'L' : 'kg'}`;
}

/** An amount in a recipe. One that two decimals would put more than 5% out is refused. */
function measured(value: number, unit: 'mL' | 'g'): string {
  if (!Number.isFinite(value)) throw new Error('These numbers are too large to work with.');
  const small = twoDecimals(round(value));
  const printed = small < 1000 ? small : twoDecimals(round(value / 1000)) * 1000;
  if (printed === 0 || Math.abs(printed - value) > value * 0.05) throw new Error(TOO_SMALL);
  return amount(value, unit);
}

/** A blank field arrives as NaN. */
function need(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new Error(`Fill in ${name} with a number.`);
}

const capital = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

function positive(value: number, name: string): void {
  need(value, name);
  if (value <= 0) throw new Error(`${capital(name)} must be more than 0.`);
}

function count(value: number, name: string): void {
  need(value, name);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${capital(name)} must be a whole number, 1 or more.`);
}

function atMost100(value: number, name: string): void {
  if (value > 100) throw new Error(`${capital(name)} cannot be more than 100.`);
}

/** What every group in every section gets, plus the spare. */
export function totalMl({ mlPerGroup, groups, sections, sparePercent }: Batch): number {
  positive(mlPerGroup, 'the mL for each group');
  count(groups, 'the number of groups in each section');
  count(sections, 'the number of class sections');
  need(sparePercent, 'the spare, in percent,');
  if (sparePercent < 0) throw new Error('The spare, in percent, cannot be less than 0.');
  const total = round(mlPerGroup * groups * sections * (1 + sparePercent / 100));
  measured(total, 'mL');
  return total;
}

export function dilution(stock: number, target: number, batch: Batch, unit: DilutionUnit = ''): Recipe {
  positive(stock, 'the stock strength');
  positive(target, 'the strength you want');
  if (unit === '%') atMost100(stock, 'the stock strength');
  if (target > stock) throw new Error('The stock is weaker than what you want to make.');
  const total = totalMl(batch);
  const stockMl = (total * target) / stock;
  const strength = unit === 'M' ? `${stock} M` : `${stock}${unit}`;
  const water =
    target === stock
      ? 'It is already the strength you want, so add no water.'
      : `Add ${measured(total - stockMl, 'mL')} of water to make ${amount(total, 'mL')}.`;
  return { totalMl: total, lines: [`Measure ${measured(stockMl, 'mL')} of the ${strength} stock.`, water] };
}

/** A solid is dissolved first, and only then brought up to the volume, which the solid takes part of. */
function weighed(grams: number, total: number): Recipe {
  return {
    totalMl: total,
    lines: [
      `Weigh ${measured(grams, 'g')} of the solid.`,
      `Dissolve it in less water than you need, then add water to ${amount(total, 'mL')}.`,
    ],
  };
}

export function percentWeight(percent: number, batch: Batch): Recipe {
  positive(percent, 'the percent');
  const total = totalMl(batch);
  return weighed((percent / 100) * total, total);
}

export function percentVolume(percent: number, batch: Batch): Recipe {
  positive(percent, 'the percent');
  atMost100(percent, 'the percent');
  const total = totalMl(batch);
  const water = percent === 100 ? 'That is all of it, so add no water.' : `Then add water to ${amount(total, 'mL')}.`;
  return { totalMl: total, lines: [`Measure ${measured((percent / 100) * total, 'mL')} of the liquid.`, water] };
}

export function molar(molarity: number, gramsPerMole: number, batch: Batch): Recipe {
  positive(molarity, 'the molarity');
  positive(gramsPerMole, 'the molar mass');
  const total = totalMl(batch);
  return weighed(molarity * (total / 1000) * gramsPerMole, total);
}
