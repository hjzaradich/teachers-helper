import type { ThBridge } from '../../shared/ipc-contract';

declare global {
  interface Window {
    th: ThBridge;
  }
}

export const { invoke, on } = window.th;

/** What to tell the person about something that was thrown. */
export function messageOf(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}
