// What the lab kit says in the same way on screen and on paper.
import type { LabContent } from '../content-formats';
import type { LabSummary } from '../contract/labs';
import type { SafetyStep } from '../types';

export const DRAFT_NOTE = 'Draft, not yet verified by you.';

// Written as a record so that a step left out is a compile error.
const STEPS: Record<SafetyStep, true> = { sds: true, risks: true, actions: true, 'trial-run': true };
export const SAFETY_STEPS = Object.keys(STEPS) as SafetyStep[];

type Material = LabContent['materials'][number];

/** What an amount is for, to follow it. */
export const PER_TEXT: Record<Material['per'], string> = {
  group: 'per group',
  section: 'per class section',
  run: 'for all sections together',
};

const PLURALS: Partial<Record<Material['unit'], string>> = { drop: 'drops', cup: 'cups' };

/** "30 mL", or "5" for whole things. */
export function amountText({ amount, unit }: Pick<Material, 'amount' | 'unit'>): string {
  if (unit === 'each') return String(amount);
  return `${amount} ${unitText(amount, unit)}`;
}

/** The unit as it follows an amount: "1 drop", "2 drops". */
export const unitText = (amount: number, unit: Material['unit']): string =>
  amount > 1 ? (PLURALS[unit] ?? unit) : unit;

export function periodsText({ min, max }: LabContent['periods']): string {
  const count = min === max ? String(min) : `${min} to ${max}`;
  return `${count} class ${max === 1 ? 'period' : 'periods'}`;
}

export const costText = (cost: number | null): string => (cost === null ? 'not known' : `$${cost.toFixed(2)}`);

export function daysBeforeText(days: number): string {
  if (days === 0) return 'On the day';
  return days === 1 ? '1 day before' : `${days} days before`;
}

/** The steps that become tasks when a run is planned. One that is still empty does not. */
export const writtenPrepSteps = ({ prepSteps }: LabContent): LabContent['prepSteps'] =>
  prepSteps.filter(({ text }) => text.trim() !== '');

/** "Thursday, January 14", with the year if it is not the year of `today`. */
export function longDate(date: string, today: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
    timeZone: 'UTC', // the date has no time, so no time zone may move it
  });
}

/** What the search box calls each lab, by id. Equal titles get a number, because equal labels count as one there. */
export function labLabels(labs: Pick<LabSummary, 'id' | 'title'>[]): Map<string, string> {
  const labels = new Map<string, string>();
  const used = new Set<string>();
  for (const { id, title } of labs) {
    let label = `Open lab: ${title}`;
    for (let n = 2; used.has(label.toLowerCase()); n++) label = `Open lab: ${title} (${n})`;
    used.add(label.toLowerCase());
    labels.set(id, label);
  }
  return labels;
}
