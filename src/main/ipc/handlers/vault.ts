import type { WebContents } from 'electron';
import { z } from 'zod';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { PlainError } from '../../plain-error';
import { askToPrint } from '../../printing/printer';
import { testHooks } from '../../test-hooks';
import type { Vault } from '../../vault/vault';
import { handle } from '../register';

/** `lock` must not reject: it says itself what went wrong. */
export function registerVaultHandlers(vault: Vault, lock: () => Promise<void>): void {
  handle('vault:status', z.void(), () => ({
    state: vault.state(),
    recoveryCodeBroken: vault.recoveryCodeBroken(),
  }));
  handle('vault:newRecoveryCode', z.void(), () => ({ recoveryCode: generateRecoveryCode() }));
  handle(
    'vault:create',
    z.strictObject({ passcode: z.string(), recoveryCode: z.string() }),
    async ({ passcode, recoveryCode }) => {
      try {
        await vault.create(passcode, recoveryCode);
      } catch (error) {
        console.error('Setup failed', error);
        throw new PlainError(
          'Your data file could not be created. Check that this computer has free space, then try again.',
        );
      }
    },
  );
  handle('vault:unlock', z.strictObject({ passcode: z.string() }), ({ passcode }) => vault.unlock(passcode));
  handle(
    'vault:unlockWithRecovery',
    z.strictObject({ recoveryCode: z.string(), newPasscode: z.string() }),
    ({ recoveryCode, newPasscode }) => vault.unlockWithRecovery(recoveryCode, newPasscode),
  );
  handle('vault:lock', z.void(), () => lock());
  handle(
    'vault:changePasscode',
    z.strictObject({ current: z.string(), next: z.string() }),
    async ({ current, next }) => {
      try {
        return { ok: await vault.changePasscode(current, next) };
      } catch (error) {
        console.error('The passcode could not be changed', error);
        throw new PlainError(
          'Your passcode was not changed. Check that this computer has free space, then try again.',
        );
      }
    },
    { requiresUnlocked: true },
  );
  handle(
    'vault:checkPasscode',
    z.strictObject({ passcode: z.string() }),
    ({ passcode }) => ({ ok: vault.verifyPasscode(passcode) }),
    { requiresUnlocked: true },
  );
  handle(
    'vault:changeRecoveryCode',
    z.strictObject({ passcode: z.string(), recoveryCode: z.string() }),
    async ({ passcode, recoveryCode }) => {
      try {
        return { ok: await vault.changeRecoveryCode(passcode, recoveryCode) };
      } catch (error) {
        console.error('The recovery code could not be changed', error);
        throw new PlainError(
          'The new code was not saved, and your old one still works. Check that this computer has free space, then try again.',
        );
      }
    },
    { requiresUnlocked: true },
  );
  handle('vault:recoverOptions', z.void(), async () =>
    (await vault.recoverOptions()).map(({ id, takenAt }) => ({ id, takenAt: takenAt.toISOString() })),
  );
  handle('vault:recoverFrom', z.strictObject({ id: z.string(), passcode: z.string() }), async ({ id, passcode }) => {
    try {
      return await vault.recoverFrom(id, passcode);
    } catch (error) {
      console.error('A snapshot could not be restored', error);
      throw new PlainError('That copy could not be restored. Please try again, or choose another one.');
    }
  });
  handle('print:window', z.void(), (_req, event) => printPage(event.sender));
}

async function printPage(page: WebContents): Promise<void> {
  if (testHooks) {
    testHooks.printCalls += 1;
    return;
  }
  const problem = await askToPrint(page);
  if (problem === null) return;
  console.error('Printing failed:', problem);
  throw new PlainError('Printing did not work. You can write it down instead.');
}
