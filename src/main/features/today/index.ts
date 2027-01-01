import { z } from 'zod';
import { localDate } from '../../../shared/dates';
import { broadcast, handle } from '../../ipc/register';
import type { FeatureContext } from '../context';
import { buildToday } from './today';

const UNLOCKED = { requiresUnlocked: true };

// Called once, at start-up.
export function registerToday({ vault, clock, backups, onDay }: FeatureContext): void {
  handle(
    'today:get',
    z.void(),
    () => {
      const now = clock.now();
      const { lastOkAt } = backups.status();
      return vault.read((db) => buildToday(db, { today: localDate(now), now, lastBackupOkAt: lastOkAt }));
    },
    UNLOCKED,
  );
  // What is due changes with the date, though nothing in the data does.
  onDay(() => broadcast('data:changed', { tables: ['day'] }));
}
