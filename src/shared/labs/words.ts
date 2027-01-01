// What the lab kit says in the same way on screen and on paper.
import type { LabContent } from '../content-formats';
import type { InquiryLevel, LabRun, LabSummary } from '../contract/labs';
import type { SafetyStep } from '../types';

export const isWritten = (text: string): boolean => text.trim() !== '';

export const DRAFT_NOTE = 'Draft, not yet verified by you.';

// Written as a record so that a step left out is a compile error.
const STEPS: Record<SafetyStep, true> = { sds: true, risks: true, actions: true, 'trial-run': true };
export const SAFETY_STEPS = Object.keys(STEPS) as SafetyStep[];

/** The three versions of a lab, with what each is called. */
export const LEVELS: { level: InquiryLevel; label: string }[] = [
  { level: 'full', label: 'Full procedure' },
  { level: 'questionOnly', label: 'Question only' },
  { level: 'studentDesigned', label: 'Student-designed' },
];

type Material = LabContent['materials'][number];

/** What an amount is for, to follow it. */
export const PER_TEXT: Record<Material['per'], string> = {
  group: 'per group',
  section: 'per class section',
  run: 'for all sections together',
};

const PLURALS: Partial<Record<Material['unit'], string>> = { drop: 'drops', cup: 'cups' };

/** In full, where String() would write a very small number as "5e-7". */
export const numberText = (n: number): string =>
  n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 100 });

/** "30 mL", or "5" for whole things. */
export function amountText({ amount, unit }: Pick<Material, 'amount' | 'unit'>): string {
  if (unit === 'each') return numberText(amount);
  return `${numberText(amount)} ${unitText(amount, unit)}`;
}

/** What stands in for the name of a material or a piece of equipment that has none. */
export const named = (name: string): string => (isWritten(name) ? name.trim() : 'No name yet');

/** "2 per group", or "1 for 8 groups" for an eighth. */
export function perGroupText(perGroup: number): string {
  const groups = Math.round(1 / perGroup);
  // Not by asking if 1 / perGroup is whole: for a 49th, a computer gets a little more than 49.
  return groups > 1 && perGroup === 1 / groups ? `1 for ${groups} groups` : `${numberText(perGroup)} per group`;
}

/** The unit as it follows an amount: "1 drop", "2 drops". */
export const unitText = (amount: number, unit: Material['unit']): string =>
  amount > 1 ? (PLURALS[unit] ?? unit) : unit;

export function periodsText({ min, max }: LabContent['periods']): string {
  const count = min === max ? String(min) : `${min} to ${max}`;
  return `${count} class ${max === 1 ? 'period' : 'periods'}`;
}

export function costText(cost: number | null): string {
  if (cost === null) return 'not known';
  return cost > 0 && cost < 0.01 ? 'less than $0.01' : `$${cost.toFixed(2)}`;
}

export function daysBeforeText(days: number): string {
  if (days === 0) return 'On the day';
  return days === 1 ? '1 day before' : `${days} days before`;
}

/** Goes wherever amounts are shown that were worked out for a run. */
export const ROUNDED_NOTE = 'Amounts are rounded up a little. Things you count are rounded up to whole ones.';

export const sectionsText = (sections: number): string => `${sections} ${sections === 1 ? 'section' : 'sections'}`;

export const groupsText = (groups: number): string => `${groups} ${groups === 1 ? 'group' : 'groups'} in each`;

export const spareText = (percent: number): string => `${numberText(percent)}% spare`;

/** The steps that become tasks when a run is planned, the first to be done first. One that is still empty does not. */
export const writtenPrepSteps = ({ prepSteps }: LabContent): LabContent['prepSteps'] =>
  prepSteps.filter(({ text }) => isWritten(text)).sort((a, b) => b.daysBefore - a.daysBefore);

/** Numbered the same wherever they are shown. */
export const askedQuestions = ({ analysisQuestions }: LabContent): LabContent['analysisQuestions'] =>
  analysisQuestions.filter(({ question }) => isWritten(question));

/** Answers whose question is not written yet. They follow the questions, each after `UNASKED_LABEL`. */
export const unaskedAnswers = ({ analysisQuestions }: LabContent): string[] =>
  analysisQuestions
    .filter(({ question, answer }) => !isWritten(question) && isWritten(answer))
    .map(({ answer }) => answer);

export const UNASKED_LABEL = 'An answer that has no question yet:';

const TEACHER_PREFIX = 'For the teacher';

/** True for a material or piece of equipment that students do not collect themselves, by how its note starts. */
export const isForTeacher = ({ note }: Pick<Material, 'note'>): boolean =>
  new RegExp(`^${TEACHER_PREFIX}\\b`, 'i').test(note.trim());

/** What the handout calls the list of those. */
export const TEACHER_LIST = 'Your teacher handles';

export const TEACHER_HELP = `If a note starts with “${TEACHER_PREFIX}”, the handout lists that item under “${TEACHER_LIST}”, without an amount.`;

/** The parts that a handout will not have because nothing is written for them, each as a sentence. */
export function handoutGaps({ hazards, procedures }: LabContent, level: InquiryLevel): string[] {
  const { intro, steps } = procedures[level];
  const gaps: string[] = [];
  if (!hazards.some(({ hazard, precaution }) => isWritten(hazard + precaution))) {
    gaps.push('No hazards are written in this lab, so the handout has no “Stay safe” part.');
  }
  if (![intro, ...steps].some(isWritten)) {
    gaps.push('This version has no introduction and no steps, so the handout has no “What to do” part.');
  }
  return gaps;
}

/** "Thursday, January 14", with the year if it is not the year of `today`, and always without `today`. */
export function longDate(date: string, today?: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: date.slice(0, 4) === today?.slice(0, 4) ? undefined : 'numeric',
    timeZone: 'UTC', // the date has no time, so no time zone may move it
  });
}

/** What to call each run of one lab, by id: its day, and what tells it from the others on that day. */
export function runLabels(
  runs: Pick<LabRun, 'id' | 'date' | 'sections' | 'groupsPerSection'>[],
  today: string,
): Map<string, string> {
  return new Map(
    runs.map((run) => {
      const day = longDate(run.date, today);
      const sameDay = runs.filter(({ date }) => date === run.date);
      if (sameDay.length === 1) return [run.id, day];
      const size = `${sectionsText(run.sections)}, ${groupsText(run.groupsPerSection)}`;
      const equal = sameDay.filter(
        ({ sections, groupsPerSection }) => sections === run.sections && groupsPerSection === run.groupsPerSection,
      );
      return [run.id, `${day} (${size}${equal.length > 1 ? `, run ${equal.indexOf(run) + 1}` : ''})`];
    }),
  );
}

export const SDS_NOTE = 'Read its Safety Data Sheet.';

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
