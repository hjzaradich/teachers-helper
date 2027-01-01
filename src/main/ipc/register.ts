import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { z } from 'zod';
import type { IpcEvents, IpcInvoke, IpcReply } from '../../shared/ipc-contract';
import { APP_ORIGIN } from '../security/app-protocol';
import { devServerUrl } from '../security/network-block';

/** An error whose message is written for the person at the screen. Any other error stays in the log. */
export class PlainError extends Error {
  override name = 'PlainError';
}

type Refusal = 'bad-sender' | 'bad-request' | 'locked';

const REFUSED: Record<Refusal, string> = {
  'bad-sender': 'That could not be done.',
  'bad-request': 'That could not be done.',
  locked: "Teacher's Helper is locked.",
};

let isUnlocked = () => false;

/** Must be called before any request that needs the vault unlocked. */
export function configureIpc(o: { isUnlocked(): boolean }): void {
  isUnlocked = o.isUnlocked;
}

// URL.origin is "null" for app://, so the origin is put together here.
function originOf(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const { protocol, host } = new URL(url);
  return `${protocol}//${host}`;
}

function allowedOrigins(): string[] {
  return [APP_ORIGIN, devServerUrl()?.href].flatMap((url) => (url && originOf(url)) ?? []);
}

export function checkRequest<T>(a: {
  senderUrl: string;
  allowedOrigins: string[];
  schema: z.ZodType<T>;
  payload: unknown;
  requiresUnlocked: boolean;
  unlocked: boolean;
}): { ok: true; value: T } | { ok: false; error: Refusal } {
  const origin = originOf(a.senderUrl);
  if (origin === null || !a.allowedOrigins.includes(origin)) return { ok: false, error: 'bad-sender' };
  if (a.requiresUnlocked && !a.unlocked) return { ok: false, error: 'locked' };
  const parsed = a.schema.safeParse(a.payload);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: 'bad-request' };
}

/** Answers one channel. `fn` also gets the event, for the few that act on the window that asked. */
export function handle<K extends keyof IpcInvoke>(
  channel: K,
  schema: z.ZodType<IpcInvoke[K][0]>,
  fn: (req: IpcInvoke[K][0], event: IpcMainInvokeEvent) => Promise<IpcInvoke[K][1]> | IpcInvoke[K][1],
  opts: { requiresUnlocked?: boolean } = {},
): void {
  ipcMain.handle(channel, async (event, payload: unknown): Promise<IpcReply<IpcInvoke[K][1]>> => {
    const request = checkRequest({
      senderUrl: event.senderFrame?.url ?? '',
      allowedOrigins: allowedOrigins(),
      schema,
      payload,
      requiresUnlocked: opts.requiresUnlocked ?? false,
      unlocked: isUnlocked(),
    });
    if (!request.ok) {
      // Never log the request itself: it can hold a passcode.
      console.error(`Refused ${channel}: ${request.error}`);
      return { ok: false, message: REFUSED[request.error] };
    }
    try {
      return { ok: true, value: await fn(request.value, event) };
    } catch (error) {
      if (error instanceof PlainError) return { ok: false, message: error.message };
      console.error(`${channel} failed`, error);
      return { ok: false, message: 'Something went wrong. Please try again.' };
    }
  });
}

/** Tells every open window. */
export function broadcast<K extends keyof IpcEvents>(channel: K, payload: IpcEvents[K]): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(channel, payload);
}
