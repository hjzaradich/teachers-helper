// Days without a time are YYYY-MM-DD strings in the Mac's own time zone.

/** The day a moment falls on here. toISOString() would give the day in London instead. */
export function localDate(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  // Noon, so that a clock change cannot move it to another day.
  return localDate(new Date(year, month - 1, day + days, 12));
}

const WRITTEN_AS_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A date field takes "27" as the year 0027 and calls it valid. */
const yearIsPlausible = (text: string) => text >= '2000' && text < '2101';

/** True for a day that exists, written as YYYY-MM-DD, in the years 2000 to 2100. */
export function isRealDate(text: string): boolean {
  if (!WRITTEN_AS_DATE.test(text) || !yearIsPlausible(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  // February 30 becomes March 2, so it does not come back the same.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** What to add to a refusal when the year is what is wrong. Empty for any other mistake. */
export function yearHint(text: string): string {
  return WRITTEN_AS_DATE.test(text) && !yearIsPlausible(text) ? ' Type the year with four digits.' : '';
}
