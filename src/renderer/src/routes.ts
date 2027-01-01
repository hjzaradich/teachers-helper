import { useSyncExternalStore } from 'react';

/** The areas of the app, in the order the sidebar shows them. */
export const ROUTES = [
  { path: '/today', label: 'Today' },
  { path: '/classes', label: 'Classes' },
  { path: '/grading', label: 'Grading' },
  { path: '/teaching', label: 'Teaching' },
  { path: '/claude-drafts', label: 'Claude drafts' },
  { path: '/school-setup', label: 'School setup' },
  { path: '/settings', label: 'Settings' },
] as const;

/** Something the search box can do besides opening a screen. */
export interface PaletteCommand {
  id: string;
  label: string;
  run(): void;
}

let commands: readonly PaletteCommand[] = [];
const listeners = new Set<() => void>();

function setCommands(next: readonly PaletteCommand[]) {
  commands = next;
  for (const listener of listeners) listener();
}

/** Adds a command to the search box. Returns a function that takes it out again. */
export function registerPaletteCommand(cmd: PaletteCommand): () => void {
  setCommands([...commands, cmd]);
  return () => setCommands(commands.filter((other) => other !== cmd));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const usePaletteCommands = () => useSyncExternalStore(subscribe, () => commands);
