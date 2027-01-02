import type { JobTypeName } from '../../../../../shared/contract/handoff';
import { KIND_MINUTES } from '../words';

const MINUTE = 60_000;
const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;

/** "12 minutes ago". `now` is in milliseconds. */
export function agoText(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / MINUTE);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return count(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? count(hours, 'hour') : count(Math.floor(hours / 24), 'day');
}

/** True once it has taken so long that Claude may have stopped to ask something. */
export const isLate = (type: JobTypeName, sentAt: string, now: number): boolean =>
  now - Date.parse(sentAt) >= 3 * KIND_MINUTES[type] * MINUTE;
