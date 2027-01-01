// When a repeating checklist is due to start. Days are YYYY-MM-DD, which sort as text.
import type { SchoolDates } from '../contract/today';
import type { RepeatRule } from '../content-formats';
import { addDays } from '../dates';

/** Getting ready for a year, and closing it, comes before the day itself. */
const DAYS_AHEAD = 14;

/** The newest start on or before `today`, or null if there is none or it cannot be known. */
export function latestStart(rule: RepeatRule, today: string, dates: SchoolDates): string | null {
  return starts(rule, today, dates).findLast((day) => day <= today) ?? null;
}

/** The first start after `today`, or null if there is none or it cannot be known. */
export function nextStart(rule: RepeatRule, today: string, dates: SchoolDates): string | null {
  return starts(rule, today, dates).find((day) => day > today) ?? null;
}

/** In order, the days around `today` on which one starts. */
function starts(rule: RepeatRule, today: string, dates: SchoolDates): string[] {
  switch (rule.kind) {
    case 'weekly': {
      const back = (new Date(`${today}T00:00:00Z`).getUTCDay() - rule.weekday + 7) % 7;
      return [addDays(today, -back - 7), addDays(today, -back), addDays(today, 7 - back)];
    }
    case 'monthly': {
      const [year, month] = today.split('-').map(Number) as [number, number];
      // Two months back, because this month's day may not have come yet.
      return [-2, -1, 0, 1].map((offset) => dayOfMonth(year, month + offset, rule.day));
    }
    case 'grading-period':
      return [...dates.gradingPeriods].sort();
    case 'year-start':
      return dates.firstDay ? [addDays(dates.firstDay, -DAYS_AHEAD)] : [];
    case 'year-end':
      return dates.lastDay ? [addDays(dates.lastDay, -DAYS_AHEAD)] : [];
    case 'manual':
      return [];
  }
}

/** `month` counts from 1 and may run over into another year. A short month gives its last day. */
function dayOfMonth(year: number, month: number, day: number): string {
  const length = new Date(year, month, 0).getDate();
  const first = new Date(year, month - 1, 1, 12);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${first.getFullYear()}-${two(first.getMonth() + 1)}-${two(Math.min(day, length))}`;
}
