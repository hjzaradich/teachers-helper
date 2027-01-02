import { z } from 'zod';
import { broadcast, handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import { randomOverride } from '../../test-hooks';
import type { FeatureContext } from '../context';
import { getPrivate, setPrivate } from './private';
import { fillScreen } from './screen';
import { classViewData, groupStudents, pickStudent } from './state';
import { ClassTimer } from './timer';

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

const here = z.array(z.string()).max(1000);

/** Class view. Called once, at start-up. */
export function registerClassView({ vault, classView, clock, holdLock, mainWindow }: FeatureContext): void {
  /** The class that is shown. It stays through a lock, so that unlocking can lead back to it. */
  let shown: string | null = null;
  const random = () => (randomOverride() ?? Math.random)();

  const timer = new ClassTimer(clock, (endsAt) => broadcast('classView:timeUp', { endsAt }));
  holdLock(() => timer.isRunning());
  const screen = fillScreen(mainWindow);

  const leave = () => {
    timer.set(null);
    screen.giveBack();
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
      const wasOn = classView.isOn();
      try {
        const data = vault.read((db) => classViewData(db, req.classId));
        shown = req.classId;
        classView.set(true); // before the window has a name to draw
        screen.fill();
        return data;
      } catch (error) {
        // If it was on, as after an unlock, the window may be on the projector until it says that it has left.
        if (!wasOn) leave();
        throw error;
      }
    },
    UNLOCKED,
  );
  handle('classView:current', z.void(), () => (shown === null ? null : { classId: shown, endsAt: timer.endsAt() }), UNLOCKED);
  handle('classView:leave', z.void(), leave, UNLOCKED);
  handle(
    'classView:pick',
    z.strictObject({ classId, here: here.optional() }),
    (req) => {
      checkShown(req.classId);
      return vault.write((db) => pickStudent(db, req, random), ['picked']);
    },
    UNLOCKED,
  );
  handle(
    'classView:makeGroups',
    z.strictObject({ classId, size, here }),
    (req) => {
      checkShown(req.classId);
      return vault.write((db) => groupStudents(db, req, random), ['group_member']);
    },
    UNLOCKED,
  );
  handle(
    'classView:timer',
    z.strictObject({ endsAt: z.iso.datetime().nullable() }),
    ({ endsAt }) => {
      if (endsAt !== null && !classView.isOn()) throw new PlainError('Class view is not on. Open it again.');
      timer.set(endsAt);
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
