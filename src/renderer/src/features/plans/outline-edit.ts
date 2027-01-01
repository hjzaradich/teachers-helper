// What the outline's editor does to an outline. No React here, so that it can be tested by itself.
import { SEGMENT_WORDS, startTimes } from '../../../../shared/plans/words';

type SegmentKind = keyof typeof SEGMENT_WORDS;

/** An outline while she edits it. Anything can be empty, and minutes that are not a whole number stay as typed. */
export interface OutlineEdit {
  title: string;
  topic: string;
  summary: string;
  objectives: string[];
  days: DayEdit[];
}
export interface DayEdit {
  title: string;
  segments: SegmentEdit[];
}
export interface SegmentEdit {
  minutes: number | string;
  /** Empty if it is not one that an outline can have. */
  kind: SegmentKind | '';
  title: string;
  teacherDoes: string;
  studentsDo: string;
  uses: string[];
  checkIns: CheckInEdit[];
}
export interface CheckInEdit {
  question: string;
  answer: string;
  misconception: string;
}

export const BLANK_CHECK_IN: CheckInEdit = { question: '', answer: '', misconception: '' };
export const BLANK_SEGMENT: SegmentEdit = {
  minutes: '',
  kind: 'activity',
  title: '',
  teacherDoes: '',
  studentsDo: '',
  uses: [],
  checkIns: [],
};
export const BLANK_DAY: DayEdit = { title: '', segments: [BLANK_SEGMENT] };

/** Content can be anything. What is not where an outline has it is left empty, and she can fill it in. */
export function asOutline(content: unknown): OutlineEdit {
  const { title, topic, summary, objectives, days } = fieldsOf(content);
  return {
    title: textOf(title),
    topic: textOf(topic),
    summary: textOf(summary),
    objectives: listOf(objectives).map(textOf),
    days: listOf(days).map(fieldsOf).map((day) => ({
      title: textOf(day.title),
      segments: listOf(day.segments).map(fieldsOf).map((segment) => ({
        minutes: typeof segment.minutes === 'number' ? segment.minutes : textOf(segment.minutes),
        kind: isKind(segment.kind) ? segment.kind : '',
        title: textOf(segment.title),
        teacherDoes: textOf(segment.teacherDoes),
        studentsDo: textOf(segment.studentsDo),
        uses: listOf(segment.uses).map(textOf),
        checkIns: listOf(segment.checkIns).map(fieldsOf).map(({ question, answer, misconception }) => ({
          question: textOf(question),
          answer: textOf(answer),
          misconception: textOf(misconception),
        })),
      })),
    })),
  };
}

const isKind = (value: unknown): value is SegmentKind => typeof value === 'string' && Object.hasOwn(SEGMENT_WORDS, value);
export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
export const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

export function moved<T>(items: T[], from: number, to: number): T[] {
  const next = items.filter((_, i) => i !== from);
  next.splice(to, 0, items[from]!);
  return next;
}

/** What is typed for the minutes. A very long number would come back in another form, so it stays text. */
export const minutesFrom = (typed: string): number | string =>
  /^\s*\d{1,5}\s*$/.test(typed) ? Number(typed) : typed;

/** For adding up. What no part can take, such as 2.5 or -5, counts as nothing. */
export const minutesOf = ({ minutes }: SegmentEdit): number =>
  typeof minutes === 'number' && Number.isInteger(minutes) && minutes > 0 ? minutes : 0;

/** When each part starts, in minutes from the start of class. */
export const startsOf = (segments: SegmentEdit[]): number[] =>
  startTimes(segments.map((segment) => ({ minutes: minutesOf(segment) })));

/** Such as "55 of 50 minutes, 5 over". Without the length of her class there is nothing to compare with. */
export function totalText(segments: SegmentEdit[], classMinutes: number | null): string {
  const total = segments.reduce((sum, segment) => sum + minutesOf(segment), 0);
  if (classMinutes === null) return total === 1 ? '1 minute' : `${total} minutes`;
  const over = total - classMinutes;
  const difference = over === 0 ? '' : `, ${Math.abs(over)} ${over > 0 ? 'over' : 'under'}`;
  return `${total} of ${classMinutes} minutes${difference}`;
}

export const linesOf = (text: string): string[] => text.split('\n').filter((line) => line.trim() !== '');
