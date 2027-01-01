import { addDays } from '../dates';

/** The day for a prep task. One that should have been done before today is late, and is put on today. */
export function prepDay(labDate: string, daysBefore: number, today: string): { date: string; late: boolean } {
  const date = addDays(labDate, -daysBefore);
  // Dates are compared as texts, which puts them in order.
  return date < today ? { date: today, late: true } : { date, late: false };
}
