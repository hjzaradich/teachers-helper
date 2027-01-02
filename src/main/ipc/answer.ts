import type { z } from 'zod';
import type { IpcInvoke } from '../../shared/ipc-contract';
import { isLocked, logFailure } from '../failures';
import { PlainError } from '../plain-error';
import { handle } from './register';

/**
 * As `handle`, for channels that need the vault unlocked and deal with what is about students. An error
 * is logged by its code only, because a message can hold a path or what is on a page.
 */
export function answer<K extends keyof IpcInvoke>(
  channel: K,
  schema: z.ZodType<IpcInvoke[K][0]>,
  fn: (req: IpcInvoke[K][0]) => Promise<IpcInvoke[K][1]> | IpcInvoke[K][1],
): void {
  handle<K>(
    channel,
    schema,
    async (req) => {
      try {
        return await fn(req);
      } catch (error) {
        if (error instanceof PlainError) throw error;
        if (isLocked(error)) throw new PlainError("Teacher's Helper is locked.");
        logFailure(`${channel} failed`, error);
        throw new PlainError('Something went wrong. Try again.');
      }
    },
    { requiresUnlocked: true },
  );
}
