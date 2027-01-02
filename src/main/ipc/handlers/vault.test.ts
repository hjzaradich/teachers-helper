import { inspect } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { PlainError } from '../../plain-error';
import type { BackUpNowResult } from './backup';
import type { Vault } from '../../vault/vault';
import { configureIpc } from '../register';
import { registerVaultHandlers } from './vault';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners, sent } = vi.hoisted(() => ({ listeners: new Map<string, Listener>(), sent: [] as string[] }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: { getAllWindows: () => [{ webContents: { send: (channel: string) => sent.push(channel) } }] },
  dialog: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const register = (vault: object, more: object = {}) =>
  registerVaultHandlers({
    vault: vault as Vault,
    lock: async () => {},
    backups: { list: async () => [], removeAll: async () => ({ kept: 1 }), whileKeeping: (_id, work) => work() },
    backUpNow: async () => MADE,
    holdQuit: (work) => work,
    backupLimitMs: 50,
    ...more,
  });
const info = (id: string) => ({ id, createdAt: '2027-01-04T12:00:00.000Z', appVersion: '0', bytes: 1 });
const MADE: BackUpNowResult = { ok: true, info: info('new') };

describe('new keys', () => {
  const ask = (request: object = {}) => listeners.get('vault:renewKeys')!({ senderFrame: { url: 'app://bundle/index.html' } },
    { current: 'correct horse', next: 'battery staple', recoveryCode: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01', deleteOldBackups: true, ...request });
  const start = (renewed: () => Promise<boolean>, more: object = {}) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    configureIpc({ isUnlocked: () => true }); register({ renewKeys: vi.fn(renewed), removeSetAside }, more);
  };
  const removeSetAside = vi.fn(async () => {});
  const changed = async () => true;
  const note = (backupNote?: unknown) => ({ ok: true, value: backupNote ? { ok: true, backupNote } : { ok: true } });

  it('make a new backup first, and then delete the others only if asked', async () => {
    const calls: string[] = [];
    const more = {
      backUpNow: async () => { calls.push('back up'); return MADE; },
      backups: { list: async () => [], removeAll: async () => { calls.push('delete'); return { kept: 1 }; }, whileKeeping: (id: string, work: () => unknown) => { calls.push(`keep ${id}`); return work(); } },
    };
    start(changed, more);
    expect(await ask({ deleteOldBackups: false })).toEqual(note()); expect(calls).toEqual(['back up']);
    expect(await ask()).toEqual(note()); expect(calls).toEqual(['back up', 'back up', 'keep new', 'delete']);
    expect(removeSetAside).toHaveBeenCalledTimes(1);
    removeSetAside.mockRejectedValueOnce(new Error('busy'));
    expect(await ask()).toEqual(note(expect.stringMatching(/^Some older copies in the app's own folder/)));
  });

  it('are announced as soon as they have changed, while the backup still runs', async () => {
    sent.length = 0;
    let finish = () => {};
    start(changed, { backUpNow: () => new Promise((resolve) => (finish = () => resolve(MADE))), backupLimitMs: 5000 });
    const answer = ask(); await vi.waitFor(() => expect(sent).toEqual(['vault:keysChanged']));
    finish(); await answer;
  });

  it('touch no backup if the passcode is wrong or the keys did not change', async () => {
    const backUpNow = vi.fn();
    start(async () => false, { backUpNow }); expect(await ask()).toEqual({ ok: true, value: { ok: false } });
    start(async () => { throw new Error('full'); }, { backUpNow });
    expect(await ask()).toEqual({ ok: false, message: expect.stringContaining('your old passcode and recovery code still work') });
    expect(backUpNow).not.toHaveBeenCalled();
  });

  it('count as changed whatever goes wrong with the backups, and say what remains', async () => {
    const removeAll = vi.fn(async () => ({ kept: 3 }));
    const backups = { list: async () => [info('new'), info('old')], removeAll, whileKeeping: (_id: string, work: () => unknown) => work() };
    const failing = { backUpNow: async () => ({ ok: false, error: 'The disk is full.' }), backups };
    start(changed, failing);
    expect(await ask()).toEqual(note('Your earlier backups were not deleted, because a new one could not be made first. The disk is full.'));
    expect(await ask({ deleteOldBackups: false })).toEqual(note('There is no backup with your new passcode yet. The disk is full.'));
    start(changed, { ...failing, backUpNow: () => new Promise(() => {}) });
    expect(await ask()).toEqual(note(expect.stringContaining('does not answer'))); expect(removeAll).not.toHaveBeenCalled();
    start(changed, { backups }); expect(await ask()).toEqual(note(expect.stringMatching(/^2 earlier backups are still/)));
    removeAll.mockRejectedValueOnce(new PlainError('Not every work sample went.'));
    expect(await ask()).toEqual(note(expect.stringMatching(/^Not every work sample went. 1 earlier backup is still/)));
    removeAll.mockRejectedValueOnce(new Error('EIO'));
    expect(await ask()).toEqual(note(expect.stringMatching(/^Your earlier backups could not all be deleted. 1 earlier/)));
    removeAll.mockReturnValueOnce(new Promise(() => {}));
    expect(await ask()).toEqual(note(expect.stringContaining('may still be there')));
  });
});

it('a new recovery code that cannot be saved is logged without the code or the passcode', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const request = { passcode: 'correct horse', recoveryCode: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01' };
  const changeRecoveryCode = vi.fn().mockRejectedValue(new Error('no space left'));
  configureIpc({ isUnlocked: () => true });
  register({ changeRecoveryCode });

  const answer = await listeners.get('vault:changeRecoveryCode')!({ senderFrame: { url: 'app://bundle/index.html' } }, request);
  expect(answer).toMatchObject({ ok: false, message: expect.stringContaining('your old one still works') });
  expect(changeRecoveryCode).toHaveBeenCalledWith(request.passcode, request.recoveryCode);
  const logged = inspect(log.mock.calls, { depth: null });
  expect(logged).toContain('no space left');
  for (const secret of Object.values(request)) expect(logged).not.toContain(secret);
});
