// One notification a day, at the time she sets, when something is due that day.
import { app, Notification } from 'electron';
import { addDays, localDate } from '../../../shared/dates';
import { testHooks } from '../../test-hooks';
import type { Db } from '../../vault/db';
import type { Clock } from '../../vault/snapshots';
import type { FeatureContext } from '../context';
import { startRule } from './checklists';

const POLL_MS = testHooks ? 200 : 15_000;
/** How far ahead the days are held for while the vault is locked. */
const DAYS_HELD = 60;

interface Due {
  count: number;
  first: string | null;
}

// What counts on a day: a task that is still open, and a checklist started then with something left.
const OPEN_TASK = 'NOT done';
// The items are gone through once. Asked checklist by checklist, each question would go through all of them.
const UNFINISHED_LIST = `closed_at IS NULL AND id IN (SELECT checklist_id FROM checklist_item WHERE done_at IS NULL)`;

/** Open tasks due that day, then checklists starting that day. */
export function dueOn(db: Db, date: string): Due {
  const titles = (sql: string, param: string) => db.all<{ title: string }>(sql, [param]).map(({ title }) => title);
  const tasks = titles(`SELECT title FROM task WHERE ${OPEN_TASK} AND due_date = ? ORDER BY created_at, rowid`, date);
  const started = titles(`SELECT title FROM checklist WHERE ${UNFINISHED_LIST} AND started_on = ? ORDER BY rowid`, date);
  // One that has yet to be started, by the rule that will start it.
  const starting = startsOn(startRule(db), date).flatMap((templateId) =>
    titles('SELECT title FROM checklist_template WHERE id = ?', templateId),
  );
  const all = [...tasks, ...started, ...starting];
  return { count: all.length, first: all[0] ?? null };
}

/** The templates that have yet to start one, and will on this very day. */
const startsOn = (rule: ReturnType<typeof startRule>, date: string): string[] =>
  rule(date)
    .filter(({ start }) => start === date)
    .map(({ templateId }) => templateId);

/**
 * The days from `from` on which `dueOn` counts something. Dates only, so that it can be kept while
 * locked. It runs at every change, so each table is read once and not once for each day.
 */
export function dueDates(db: Db, from: string, days: number): Set<string> {
  const dates = Array.from({ length: days }, (_, offset) => addDays(from, offset));
  const range = [from, addDays(from, days - 1)];
  const stored = (sql: string) => db.all<{ date: string }>(sql, range).map(({ date }) => date);
  const held = new Set([
    ...stored(`SELECT DISTINCT due_date AS date FROM task WHERE ${OPEN_TASK} AND due_date BETWEEN ? AND ?`),
    ...stored(`SELECT DISTINCT started_on AS date FROM checklist WHERE ${UNFINISHED_LIST} AND started_on BETWEEN ? AND ?`),
  ]);
  const rule = startRule(db);
  return new Set(dates.filter((date) => held.has(date) || startsOn(rule, date).length > 0));
}

export function reminderText(due: Due | 'locked'): string {
  if (due === 'locked') return "Something is due today. Open Teacher's Helper to see it.";
  if (due.count === 1) return `1 thing is due today: ${due.first}`;
  return `${due.count} things are due today. First: ${due.first}`;
}

interface ReminderOptions {
  now(): Date;
  /** HH:MM, or null while reminders are off. */
  getTime(): string | null;
  whatIsDue(today: string): Due | 'locked' | null;
  show(text: string): void;
  pollMs?: number;
}

/** Shows a reminder when the set time has passed since the last look at the clock. */
export class Reminders {
  private lastLook: number | undefined;
  /** The day and time that have passed already, whether or not there was anything to say. */
  private used: string | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly opts: ReminderOptions) {}

  look(): void {
    const now = this.opts.now();
    const before = this.lastLook;
    this.lastLook = now.getTime();
    const time = this.opts.getTime();
    // The first look has nothing before it, so opening the app after the time says nothing.
    if (before === undefined || time === null) return;
    const today = localDate(now);
    // With the time, so that a new one that is still ahead counts that day too.
    const thisTime = `${today} ${time}`;
    const [hours, minutes] = time.split(':').map(Number) as [number, number];
    const setFor = new Date(now).setHours(hours, minutes, 0, 0);
    // The look before may be from yesterday, when the Mac has slept through the night.
    if (this.used === thisTime || before >= setFor || now.getTime() < setFor) return;
    let due;
    try {
      due = this.opts.whatIsDue(today);
    } catch (error) {
      // As if this look had not been, so that the next one tries again.
      this.lastLook = before;
      throw error;
    }
    this.used = thisTime;
    if (due !== null && (due === 'locked' || due.count > 0)) this.opts.show(reminderText(due));
  }

  // A poll, because a long timer would come late after the Mac has slept.
  start(): void {
    this.stop();
    const look = () => {
      try {
        this.look();
      } catch (error) {
        console.error('The reminder could not be shown', error);
      }
    };
    look();
    this.timer = setInterval(look, this.opts.pollMs ?? POLL_MS);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}

/**
 * What is due, from the vault while it is open. While it is locked only the days are known, as they
 * stood at the last change. Nothing is known if it has not been open since the app started.
 */
export function dueSource(vault: FeatureContext['vault'], clock: Clock): ReminderOptions['whatIsDue'] {
  let held = new Set<string>();
  const hold = () => {
    // A failure here must not keep the windows from hearing of the change.
    try {
      held = vault.read((db) => dueDates(db, localDate(clock.now()), DAYS_HELD));
    } catch (error) {
      console.error('The days with something due could not be read', error);
    }
  };
  // At every change, because by the time of a lock it is too late to read.
  vault.on('changed', hold);
  vault.on('state', (state) => {
    if (state === 'unlocked') hold();
  });
  return (today) => {
    if (vault.state() === 'unlocked') return vault.read((db) => dueOn(db, today));
    return held.has(today) ? 'locked' : null;
  };
}

/** In class view a reminder names nothing, about a student or not: it can come up on the projector. */
export const unnamedInClassView =
  (whatIsDue: ReminderOptions['whatIsDue'], classView: FeatureContext['classView']): ReminderOptions['whatIsDue'] =>
  (today) => {
    const due = whatIsDue(today);
    return classView.isOn() && due !== null && due !== 'locked' ? (due.count > 0 ? 'locked' : null) : due;
  };

/**
 * Puts a text up as a notification of the Mac's. A click on it opens the window. A lock, and class view,
 * take away the ones that name something, which would otherwise stay in Notification Center.
 */
export function notifier(
  open: () => void,
  vault: FeatureContext['vault'],
  classView: FeatureContext['classView'],
): (text: string) => void {
  // Kept, because the click of one that has been collected is lost.
  const kept = new Map<Notification, { names: boolean }>();
  let warned = false;
  const takeAway = () => {
    // A failure here must not keep the windows from hearing of the lock, or class view from starting.
    try {
      for (const [notification, { names }] of kept) {
        if (!names) continue;
        kept.delete(notification);
        notification.close();
      }
    } catch (error) {
      console.error('A reminder could not be taken away', error);
    }
  };
  vault.on('state', (state) => state === 'locked' && takeAway());
  classView.onChange((on) => on && takeAway());
  return (body) => {
    const title = app.getName();
    if (testHooks) {
      testHooks.notifications.push({ title, body });
    } else if (Notification.isSupported()) {
      const notification = new Notification({ title, body });
      kept.set(notification, { names: body !== reminderText('locked') });
      notification.on('click', open);
      // A Mac refuses one this way, without throwing. The text stays out of the log.
      notification.on('failed', (_event, error) => console.error('The Mac did not show the reminder', error));
      notification.show();
    } else if (!warned) {
      warned = true;
      console.warn('Notifications are not supported here, so no reminder is shown');
    }
  };
}

// Called once, at start-up.
export function registerReminders({ vault, clock, settings, openMainWindow, classView }: FeatureContext): void {
  const reminders = new Reminders({
    now: () => clock.now(),
    getTime: () => settings.get().reminderTime,
    whatIsDue: unnamedInClassView(dueSource(vault, clock), classView),
    show: notifier(openMainWindow, vault, classView),
  });
  reminders.start();
  app.on('will-quit', () => reminders.stop());
}
