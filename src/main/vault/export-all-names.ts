// Names of files and folders in the export, made from names and titles of hers.
import { cleanName, shortened, withoutEnd } from '../file-name';

// Without the code, the number and the ending that can follow. File systems allow 255, but Windows limits the
// whole path too, and she may choose a folder deep inside others.
const MAX_NAME_BYTES = 100;

// What Windows keeps for itself, also with something after a dot.
const RESERVED = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i;

/**
 * Equal for two names that a Mac takes for the same file: it ignores case, how accents are stored, and
 * characters that cannot be seen. Lower case comes first, because only that way "ẞ" becomes "SS".
 */
export const asOnDisk = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .toLowerCase()
    .toUpperCase()
    .normalize('NFD');

/** A name without what a Mac or Windows refuses. `kind`, such as "Student", stands in where nothing is left. */
export function safeName(title: string, kind: string): string {
  const clean = cleanName(title, ' ');
  const safe = withoutEnd(shortened(RESERVED.test(clean) ? `${kind} ${clean}` : clean, MAX_NAME_BYTES));
  return asOnDisk(safe) ? safe : kind;
}

/** For one folder: gives each name back as it is, or with a number if it is taken. */
export function uniqueNames(): (name: string) => string {
  const taken = new Set<string>();
  return (base) => {
    let name = base;
    for (let n = 2; taken.has(asOnDisk(name)); n++) name = `${base} ${n}`;
    taken.add(asOnDisk(name));
    return name;
  };
}
