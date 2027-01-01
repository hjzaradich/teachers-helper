import type { ThBridge } from '../../shared/ipc-contract';

declare global {
  interface Window {
    th: ThBridge;
  }
}

export const { invoke, on } = window.th;
