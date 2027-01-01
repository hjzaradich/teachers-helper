import { inspect } from 'node:util';
import { expect, it, vi } from 'vitest';
import type { Vault } from '../../vault/vault';
import { configureIpc } from '../register';
import { registerVaultHandlers } from './vault';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, Listener>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: {},
  dialog: {},
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

it('a new recovery code that cannot be saved is logged without the code or the passcode', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const request = { passcode: 'correct horse', recoveryCode: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01' };
  const changeRecoveryCode = vi.fn().mockRejectedValue(new Error('no space left'));
  configureIpc({ isUnlocked: () => true });
  registerVaultHandlers({ changeRecoveryCode } as unknown as Vault, async () => {});

  const answer = await listeners.get('vault:changeRecoveryCode')!({ senderFrame: { url: 'app://bundle/index.html' } }, request);
  expect(answer).toMatchObject({ ok: false, message: expect.stringContaining('your old one still works') });
  expect(changeRecoveryCode).toHaveBeenCalledWith(request.passcode, request.recoveryCode);
  const logged = inspect(log.mock.calls, { depth: null });
  expect(logged).toContain('no space left');
  for (const secret of Object.values(request)) expect(logged).not.toContain(secret);
});
