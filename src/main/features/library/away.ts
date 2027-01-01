import type { Stats } from 'node:fs';

/** True for a file that is listed but still has to be downloaded from iCloud. Reading it waits until it is here. */
export const isAway = (file: Stats): boolean => file.isFile() && file.size > 0 && file.blocks === 0;
