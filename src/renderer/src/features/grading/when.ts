import { localDate } from '../../../../shared/dates';
import { longDate } from '../../../../shared/labs/words';

/** "Friday, January 8 at 3:00 PM" */
export function momentText(iso: string): string {
  const moment = new Date(iso);
  const time = moment.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${longDate(localDate(moment), localDate(new Date()))} at ${time}`;
}
