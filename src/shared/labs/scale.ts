// How much a planned lab needs.
import { z } from 'zod';
import type { LabContent } from '../content-formats';
import { unitText } from './words';

/** What a run is scaled by. */
export const runSizeSchema = z.strictObject({
  sections: z.int().min(1).max(20),
  groupsPerSection: z.int().min(1).max(30),
  sparePercent: z.number().min(0).max(100),
});
export type RunSize = z.infer<typeof runSizeSchema>;

type Material = LabContent['materials'][number];

/** `total` is in the unit of the lab. `text` is for reading, and is never less than `total`. */
export function scaleMaterials(
  lab: LabContent,
  { sections, groupsPerSection, sparePercent }: RunSize,
): { name: string; total: number; text: string; note: string; sds: boolean }[] {
  const times: Record<Material['per'], number> = { group: sections * groupsPerSection, section: sections, run: 1 };
  return lab.materials.map(({ name, amount, unit, per, note, sds }) => {
    const exact = clean(amount * times[per] * (1 + sparePercent / 100));
    const total = unit === 'each' ? Math.ceil(exact) : exact;
    return { name, total, text: totalText(total, unit), note, sds };
  });
}

/** What has to be in the room at one time. Each section uses it again, so there is no spare. */
export function equipmentFor(lab: LabContent, groupsPerSection: number): { name: string; count: number; note: string }[] {
  return lab.equipment.map(({ name, perGroup, note }) => ({
    name,
    count: Math.ceil(clean(perGroup * groupsPerSection)),
    note,
  }));
}

/** Without the tiny error that computers make when they multiply, which rounding up would turn into one more. */
const clean = (n: number) => Number(n.toFixed(9)) || n;

const LARGER: Partial<Record<Material['unit'], string>> = { mL: 'L', g: 'kg' };

function totalText(total: number, unit: Material['unit']): string {
  const larger = LARGER[unit];
  const rounded = roundUp(total);
  // Compared once rounded, so that 999.5 g is not "1,000 g".
  if (larger && rounded >= 1000) return `${inWords(roundUp(total / 1000))} ${larger}`;
  return unit === 'each' ? inWords(total) : `${inWords(rounded)} ${unitText(rounded, unit)}`;
}

/** To three digits, or to a whole number if that has more. */
function roundUp(n: number): number {
  const decimals = Math.min(20, Math.max(0, 2 - Math.floor(Math.log10(n))));
  return Math.ceil(clean(n * 10 ** decimals)) / 10 ** decimals;
}

const inWords = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 20 });
