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

/** True for a day that exists, written as YYYY-MM-DD. */
export function isRealDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  // February 30 becomes March 2, so it does not come back the same.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}
