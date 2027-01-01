import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PlainError } from '../plain-error';
import { checkRequest, configureIpc, handle } from './register';

type Listener = (event: { senderFrame: { url: string } | null }, payload: unknown) => Promise<unknown>;
const listeners = vi.hoisted(() => new Map<string, unknown>());

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  ipcMain: { handle: (channel: string, listener: unknown) => listeners.set(channel, listener) },
}));

it('rejects a foreign sender, a malformed payload and a locked vault', () => {
  const base = { allowedOrigins: ['app://bundle'], schema: z.object({ passcode: z.string() }), senderUrl: 'app://bundle/index.html', payload: { passcode: 'x' }, requiresUnlocked: true, unlocked: true };
  expect(checkRequest(base)).toEqual({ ok: true, value: { passcode: 'x' } });
  expect(checkRequest({ ...base, senderUrl: 'https://evil.example/' })).toEqual({ ok: false, error: 'bad-sender' });
  expect(checkRequest({ ...base, payload: { passcode: 1 } })).toEqual({ ok: false, error: 'bad-request' });
  expect(checkRequest({ ...base, unlocked: false })).toEqual({ ok: false, error: 'locked' });
});

it.each(['', 'about:blank', 'app://bundle.evil/index.html', 'app://bundle@evil/index.html', 'http://bundle/'])(
  'takes no request from %j',
  (senderUrl) => {
    const request = { allowedOrigins: ['app://bundle'], schema: z.void(), payload: undefined, requiresUnlocked: false, unlocked: false };
    expect(checkRequest({ ...request, senderUrl })).toEqual({ ok: false, error: 'bad-sender' });
  },
);

describe('handle', () => {
  const schema = z.strictObject({ passcode: z.string() });
  const secret = 'correct horse';
  const send = (payload: unknown, url = 'app://bundle/index.html') =>
    (listeners.get('vault:unlock') as Listener)({ senderFrame: { url } }, payload);
  let unlocked: boolean;
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    unlocked = true;
    configureIpc({ isUnlocked: () => unlocked });
    log = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('answers a good request', async () => {
    handle('vault:unlock', schema, () => ({ ok: true }));
    expect(await send({ passcode: secret })).toEqual({ ok: true, value: { ok: true } });
  });

  it('runs nothing for a refused request, and logs none of what was sent', async () => {
    const fn = vi.fn(() => ({ ok: true }) as const);
    handle('vault:unlock', schema, fn, { requiresUnlocked: true });
    const refused = { ok: false, message: 'That could not be done.' };
    expect(await send({ passcode: secret }, 'https://evil.example/')).toEqual(refused);
    expect(await send({ passcode: secret, extra: 1 })).toEqual(refused);
    unlocked = false;
    expect(await send({ passcode: secret })).toEqual({ ok: false, message: "Teacher's Helper is locked." });
    expect(fn).not.toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
  });

  it('passes on a plain message and hides every other error', async () => {
    handle('vault:unlock', schema, () => {
      throw new PlainError('That folder cannot be used.');
    });
    expect(await send({ passcode: secret })).toEqual({ ok: false, message: 'That folder cannot be used.' });
    handle('vault:unlock', schema, async () => {
      throw new Error('EIO: /some/path');
    });
    expect(await send({ passcode: secret })).toEqual({ ok: false, message: 'Something went wrong. Please try again.' });
  });
});
