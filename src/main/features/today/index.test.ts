// The channels and the start of a day, with the window and the vault stood in for.
import { beforeEach, expect, it, vi } from 'vitest';
import type { TodayView } from '../../../shared/contract/today';
import type { FeatureContext } from '../context';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { registerToday } from '.';

type Handler = (req?: unknown) => unknown;
const ipc = vi.hoisted(() => ({ handlers: new Map<string, unknown>(), broadcast: vi.fn() }));
vi.mock('../../ipc/register', () => ({
  handle: (channel: string, _schema: unknown, fn: (req?: unknown) => unknown) => ipc.handlers.set(channel, fn),
  broadcast: ipc.broadcast,
}));
// Its timer and notifications need Electron. It has tests of its own.
vi.mock('./reminders', () => ({ registerReminders: () => {} }));

let db: Db;
let newDay: () => void;
let backup: { lastOkAt: string | null; lastError: string | null };
const write = vi.fn((fn: (d: Db) => unknown) => db.transaction(() => fn(db)));
const ask = <T = TodayView>(channel: string, req?: unknown) => (ipc.handlers.get(channel) as Handler)(req) as T;

beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  backup = { lastOkAt: null, lastError: null };
  vi.clearAllMocks();
  registerToday({
    vault: { read: (fn: (d: Db) => unknown) => fn(db), write },
    clock: { now: () => new Date(2027, 0, 6, 9) },
    backups: { status: () => backup },
    onDay: (fn: () => void) => (newDay = fn),
  } as unknown as FeatureContext);
});

it('says the day is new even if the write fails', () => {
  write.mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  expect(() => newDay()).toThrow('disk full');
  expect(ipc.broadcast).toHaveBeenCalledWith('data:changed', { tables: ['day'] });
});

it('does not warn about backups before the folder has been looked at', () => {
  expect(ask('today:get').backup).toBeNull();
  backup.lastError = 'The backup folder cannot be written to.';
  expect(ask('today:get').backup).toEqual({ lastOkAt: null });
  backup = { lastOkAt: '2026-12-01T08:00:00Z', lastError: null };
  expect(ask('today:get').backup).toEqual({ lastOkAt: '2026-12-01T08:00:00Z' });
});

it('saves the school dates and starts what they make due in one write', () => {
  const { id } = ask<{ id: string }>('checklists:saveTemplate', { id: null, title: 'Pack up', repeat: { kind: 'year-end' }, items: ['a'] });
  ask('checklists:setActive', { id, active: true });
  write.mockClear();
  ask('schoolDates:set', { firstDay: null, lastDay: '2027-01-20', gradingPeriods: [] });
  expect(write).toHaveBeenCalledTimes(1);
  expect(ask<{ open: unknown[] }>('checklists:get').open).toHaveLength(1);
});
