import { z } from 'zod';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import { randomOverride } from '../../test-hooks';
import type { FeatureContext } from '../context';
import { getPrivate, setPrivate } from './private';
import { classViewData, groupStudents, pickStudent } from './state';

const UNLOCKED = { requiresUnlocked: true };

const classId = z.string();
const byClass = z.strictObject({ classId });
// Far above what is allowed, which saving says in words.
const roles = z.array(z.string().max(200)).max(100);
const count = z.int().min(1).max(100);
const size = z.discriminatedUnion('by', [
  z.strictObject({ by: z.literal('size'), size: count }),
  z.strictObject({ by: z.literal('count'), count }),
]);

/** Class view. Called once, at start-up. `classView:timer` comes with the timer. */
export function registerClassView({ vault, classView }: FeatureContext): void {
  /** The class that is shown. It stays through a lock, so that unlocking can lead back to it. */
  let shown: string | null = null;
  const random = () => (randomOverride() ?? Math.random)();

  const leave = () => {
    shown = null;
    classView.set(false);
  };
  const checkShown = (id: string) => {
    if (!classView.isOn() || shown !== id) throw new PlainError('Class view is not on for this class. Open it again.');
  };

  handle(
    'classView:enter',
    byClass,
    (req) => {
      try {
        const data = vault.read((db) => classViewData(db, req.classId));
        shown = req.classId;
        classView.set(true);
        return data;
      } catch (error) {
        leave();
        throw error;
      }
    },
    UNLOCKED,
  );
  handle('classView:current', z.void(), () => (shown === null ? null : { classId: shown }), UNLOCKED);
  handle('classView:leave', z.void(), leave, UNLOCKED);
  handle(
    'classView:pick',
    byClass,
    (req) => {
      checkShown(req.classId);
      return vault.write((db) => pickStudent(db, req.classId, random), ['picked']);
    },
    UNLOCKED,
  );
  handle(
    'classView:makeGroups',
    z.strictObject({ classId, size, here: z.array(z.string()).max(1000) }),
    (req) => {
      checkShown(req.classId);
      return vault.write((db) => groupStudents(db, req, random), ['group_member']);
    },
    UNLOCKED,
  );

  handle('classView:getPrivate', byClass, (req) => vault.read((db) => getPrivate(db, req.classId)), UNLOCKED);
  handle(
    'classView:setPrivate',
    z.strictObject({ classId, keepApart: z.array(z.tuple([z.string(), z.string()])).max(10_000), roles }),
    (input) => vault.write((db) => setPrivate(db, input), ['keep_apart', 'app_value']),
    UNLOCKED,
  );
}
