// What is kept under other names beside the data: for a step that is cut short, or in case it is ever
// wanted. These names are the only ones that are ever looked for or deleted here.
import { existsSync, readdirSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const STAMP = String.raw`\d{8}T\d{9}Z`;
const KEPT_KEYS = new RegExp(`^vault\\.keys\\.kept-${STAMP}\\.json$`);
const SET_ASIDE = [
  /^pre-restore-\d{4}-\d\d-\d\dT\d{6}(-\d+)?$/,
  new RegExp(`^vault\\.damaged-${STAMP}\\.thdb(\\.tmp)?$`),
  new RegExp(`^vault\\.keys\\.interrupted-${STAMP}\\.json$`),
  new RegExp(`^vault\\.keys\\.kept-${STAMP}\\.json\\.tmp$`),
];

function unusedName(userData: string, prefix: string, extension: string, now: Date): string {
  const nameAt = (time: number) =>
    join(userData, `${prefix}${new Date(time).toISOString().replace(/[-:.]/g, '')}${extension}`);
  let time = now.getTime();
  while (existsSync(nameAt(time))) time++;
  return nameAt(time);
}

/** For a data file that cannot be opened. */
export const damagedName = (userData: string, now: Date) => unusedName(userData, 'vault.damaged-', '.thdb', now);

/** For keys that nothing uses any more. */
export const interruptedName = (userData: string, now: Date) =>
  unusedName(userData, 'vault.keys.interrupted-', '.json', now);

/** For keys that may open the data until a restore has ended. An unlock tries them too. */
export const keptKeysName = (userData: string, now: Date) => unusedName(userData, 'vault.keys.kept-', '.json', now);

/** The keys that a restore which was cut short has kept. Throws if the folder cannot be read. */
export function keptKeys(userData: string): string[] {
  try {
    return readdirSync(userData)
      .filter((name) => KEPT_KEYS.test(name))
      .sort()
      .map((name) => join(userData, name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

/** Deletes all that was set aside and that no unlock uses. Tries each one, and then rejects if any is left. */
export async function deleteSetAside(userData: string): Promise<void> {
  let problem: unknown;
  for (const name of await readdir(userData)) {
    if (!SET_ASIDE.some((pattern) => pattern.test(name))) continue;
    await rm(join(userData, name), { recursive: true, force: true }).catch((error) => (problem ??= error));
  }
  if (problem) throw new Error('Something that was set aside could not be deleted', { cause: problem });
}
