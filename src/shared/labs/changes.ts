// What a change to a lab brings with it. The main process decides by this, and the editor says it beforehand.
import type { LabContent } from '../content-formats';
import { writtenPrepSteps } from './words';

/** A change to one of these can make a lab less safe. */
const SAFETY_FIELDS = ['materials', 'equipment', 'procedures', 'hazards'] as const satisfies (keyof LabContent)[];

/** What prep is done counts for the safety check too, but not on which day or in which order. */
export const restartsSafetyCheck = (before: LabContent, after: LabContent): boolean =>
  SAFETY_FIELDS.some((field) => !isSame(before[field], after[field])) || !isSame(prepTexts(before), prepTexts(after));

const prepTexts = (lab: LabContent) => writtenPrepSteps(lab).map(({ text }) => text.trim()).sort();

/** True if planning a run would now make other prep tasks. */
export const changesPrep = (before: LabContent, after: LabContent): boolean => !isSame(prepTasks(before), prepTasks(after));

const prepTasks = (lab: LabContent) =>
  writtenPrepSteps(lab).map(({ text, daysBefore }) => `${daysBefore} ${text.trim()}`).sort();

/** For values from JSON, whatever the order of their keys. Spaces at the ends of a text are not saved. */
function isSame(a: unknown, b: unknown): boolean {
  if (typeof a === 'string' && typeof b === 'string') return a.trim() === b.trim();
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b;
  const [inA, inB] = [new Map(Object.entries(a)), new Map(Object.entries(b))];
  return inA.size === inB.size && [...inA].every(([key, value]) => inB.has(key) && isSame(value, inB.get(key)));
}
