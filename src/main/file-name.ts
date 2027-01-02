// What every file and folder name that is made from a title has in common. Each caller adds its own rules.

// What a Mac or Windows refuses. Also halves of characters and ones that do not exist, which a Mac can refuse.
const REFUSED = /[\p{Cc}\p{Cs}\p{Cn}/\\:*?"<>|]+/gu;

/** A title on one line, without what cannot be in a name, and without a dot in front, which would hide the file. */
export const cleanName = (title: string, inPlaceOfRefused: ' ' | ''): string =>
  title.replace(REFUSED, inPlaceOfRefused).replace(/\s+/g, ' ').replace(/^[\s.]+/, '');

/** Windows drops a dot or a space at the end of a name. */
export const withoutEnd = (name: string): string => name.replace(/[\s.]+$/, '');

/** As much of a name as fits. By whole characters as she sees them, so that an accent or emoji is not cut in two. */
export function shortened(name: string, maxBytes: number): string {
  let short = '';
  for (const { segment } of new Intl.Segmenter().segment(name)) {
    if (Buffer.byteLength(short + segment) > maxBytes) break;
    short += segment;
  }
  return short;
}

// Without what the caller adds: an ending, and a number or code that tells two apart. File systems allow 255,
// but Windows limits the whole path too, and she may choose a folder deep inside others.
const MAX_NAME_BYTES = 100;

// What Windows keeps for itself, also with something after a dot.
const RESERVED = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i;

/** A title without what a Mac or Windows refuses. `kind` goes in front of a name that Windows keeps. */
export function nameFromTitle(title: string, kind: string): string {
  const clean = cleanName(title, ' ');
  return withoutEnd(shortened(RESERVED.test(clean) ? `${kind} ${clean}` : clean, MAX_NAME_BYTES));
}
