// What is logged of an error, and which one means that the app is locked.

/** All that is logged of an error: its message can hold a path, and with it a name. */
export const codeOf = (error: unknown): string => (error as NodeJS.ErrnoException).code ?? (error as Error).name;

export function logFailure(what: string, error: unknown): void {
  console.error(what, codeOf(error));
}

export const isLocked = (error: unknown): boolean => (error as Error).name === 'VaultLockedError';
