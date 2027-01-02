import { useEffect, useSyncExternalStore } from 'react';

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

/** The parts of Teaching, for its links and the search box. */
export const TEACHING_PLACES = [
  { path: '/teaching/units', label: 'Units' },
  { path: '/teaching/labs', label: 'Labs' },
  { path: '/teaching/calculator', label: 'Solution calculator' },
] as const;

/** Something the search box can do besides opening a screen. */
export interface PaletteCommand {
  id: string;
  /** What she reads and searches. No two commands may have the same. */
  label: string;
  run(): void;
  /** Not listed until she has typed two letters: there are too many of these to scroll past. */
  onlyWhenTyped?: boolean;
  /** About a made-up student. */
  practice?: boolean;
}

/** The commands to list when `typed` is in the search box. */
export function listedCommands(commands: readonly PaletteCommand[], typed: string): PaletteCommand[] {
  const enough = typed.trim().length >= 2;
  return commands.filter((command) => enough || !command.onlyWhenTyped);
}

let commands: readonly PaletteCommand[] = [];
const listeners = new Set<() => void>();

function setCommands(next: readonly PaletteCommand[]) {
  commands = next;
  for (const listener of listeners) listener();
}

/** Adds commands to the search box for as long as the caller is on the page. Keep the list with useMemo. */
export function useAddPaletteCommands(added: readonly PaletteCommand[]): void {
  useEffect(() => {
    setCommands([...commands, ...added]);
    return () => setCommands(commands.filter((command) => !added.includes(command)));
  }, [added]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const usePaletteCommands = () => useSyncExternalStore(subscribe, () => commands);
