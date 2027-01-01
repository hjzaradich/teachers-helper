// One notification a day, at the time she sets, when something is due that day.
import { app, Notification } from 'electron';
import { addDays, localDate } from '../../../shared/dates';
import { testHooks } from '../../test-hooks';
import type { Db } from '../../vault/db';
import type { Clock } from '../../vault/snapshots';
import type { FeatureContext } from '../context';
import { dueStarts } from './checklists';

const POLL_MS = testHooks ? 200 : 15_000;
/** How far ahead the days are held for while the vault is locked. */
const DAYS_HELD = 60;

interface Due {
  count: number;
  first: string | null;
}

/** Open tasks due that day, then checklists starting that day. */
export function dueOn(db: Db, date: string): Due {
  const titles = (sql: string, param: string) => db.all<{ title: string }>(sql, [param]).map(({ title }) => title);
  const tasks = titles('SELECT title FROM task WHERE NOT done AND due_date = ? ORDER BY created_at, rowid', date);
  const started = titles(
    `SELECT title FROM checklist WHERE closed_at IS NULL AND started_on = ?
        AND EXISTS (SELECT 1 FROM checklist_item WHERE checklist_id = checklist.id AND done_at IS NULL)
      ORDER BY rowid`,
    date,
  );
  // One that has yet to be started, by the rule that will start it.
  const starting = dueStarts(db, date)
    .filter(({ start }) => start === date)
    .flatMap(({ templateId }) => titles('SELECT title FROM checklist_template WHERE id = ?', templateId));
  const all = [...tasks, ...started, ...starting];
  return { count: all.length, first: all[0] ?? null };
}

/** The days from `from` on which something is due. Dates only, so that it can be kept while locked. */
export function dueDates(db: Db, from: string, days: number): Set<string> {
  const dates = Array.from({ length: days }, (_, offset) => addDays(from, offset));
  return new Set(dates.filter((date) => dueOn(db, date).count > 0));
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
  /** The day whose time has passed already, whether or not there was anything to say. */
  private usedDay: string | undefined;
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
    const [hours, minutes] = time.split(':').map(Number) as [number, number];
    const setFor = new Date(now).setHours(hours, minutes, 0, 0);
    // The look before may be from yesterday, when the Mac has slept through the night.
    if (this.usedDay === today || before >= setFor || now.getTime() < setFor) return;
    this.usedDay = today;
    const due = this.opts.whatIsDue(today);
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

/** Puts a text up as a notification of the Mac's. A click on it opens the window. */
function notifier(open: () => void): (text: string) => void {
  // Kept, because the click of one that has been collected is lost.
  let shown: Notification | undefined;
  let warned = false;
  return (body) => {
    const title = app.getName();
    if (testHooks) {
      testHooks.notifications.push({ title, body });
    } else if (Notification.isSupported()) {
      shown = new Notification({ title, body });
      shown.on('click', open);
      shown.show();
    } else if (!warned) {
      warned = true;
      console.warn('Notifications are not supported here, so no reminder is shown');
    }
  };
}

// Called once, at start-up.
export function registerReminders({ vault, clock, settings, openMainWindow }: FeatureContext): void {
  const reminders = new Reminders({
    now: () => clock.now(),
    getTime: () => settings.get().reminderTime,
    whatIsDue: dueSource(vault, clock),
    show: notifier(openMainWindow),
  });
  reminders.start();
  app.on('will-quit', () => reminders.stop());
}
