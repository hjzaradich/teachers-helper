// Finds the labs that fit what she asks for.
import type { LabSummary } from '../contract/labs';

/** Equal for names that differ only in case, in spaces at the ends, or in how their accents are stored. */
const keyOf = (name: string) => name.trim().normalize('NFC').toLowerCase();

export const sameName = (a: string, b: string): boolean => keyOf(a) === keyOf(b);

/** Each name once, as it is written first. Empty ones, from labs that are half written, are left out. */
export function distinctNames(names: string[]): string[] {
  const byKey = new Map<string, string>();
  for (const name of names) {
    const key = keyOf(name);
    if (key && !byKey.has(key)) byKey.set(key, name.trim());
  }
  return [...byKey.values()];
}

/** For sorting: "10 mL" comes before "100 mL", and "é" is with "e". */
export const byName = new Intl.Collator('en', { numeric: true }).compare;

interface LabFilter {
  unitId?: string;
  topic?: string;
  /** Compared with the fewest class periods a lab can take. */
  maxPeriods?: number;
  /** Per group. A lab whose cost is not known stays in. */
  maxCost?: number;
  /** The names of the equipment she has. */
  owned: Set<string>;
  onlyOwned?: boolean;
}

/** `missing` is the equipment a lab needs that she does not have. */
export function findLabs(labs: LabSummary[], f: LabFilter): { lab: LabSummary; missing: string[] }[] {
  const owned = new Set([...f.owned].map(keyOf));
  return labs
    .filter(
      (lab) =>
        (f.unitId === undefined || lab.unitId === f.unitId) &&
        (f.topic === undefined || sameName(lab.topic, f.topic)) &&
        (f.maxPeriods === undefined || lab.periods.min <= f.maxPeriods) &&
        (f.maxCost === undefined || lab.costPerGroup === null || lab.costPerGroup <= f.maxCost),
    )
    .map((lab) => ({ lab, missing: distinctNames(lab.equipment).filter((name) => !owned.has(keyOf(name))) }))
    .filter(({ missing }) => !f.onlyOwned || missing.length === 0);
}
