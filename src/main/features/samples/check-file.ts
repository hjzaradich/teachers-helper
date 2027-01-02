// What may be kept as a work sample. The window checks too, but only here does it count.
import type { Sample } from '../../../shared/contract/samples';
import { MAX_SAMPLE_BYTES, TOO_LARGE, WRONG_TYPE } from '../../../shared/samples/limits';
import { PlainError } from '../../plain-error';

const MAX_PAGES = 50;
/** What the window makes a picture smaller to, in pixels. */
const MAX_SIDE = 2000;
// A JPEG of 600 pixels is far smaller.
const MAX_THUMB = 1024 * 1024;
const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];

/** As many of the first bytes as `isHeic` looks at. */
export const HEIC_HEAD = 12;

export const BAD_PICTURE = 'That picture cannot be read. It may be damaged.';
const BAD_PDF = 'That PDF cannot be read. It may be damaged.';
const LOCKED_PDF = 'That PDF is locked with a password. Save a copy without one, and add that.';
const TOO_MANY_PIXELS = `That picture is larger than ${MAX_SIDE} pixels on a side. Make a smaller copy, and add that.`;

const isJpeg = (bytes: Uint8Array) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
const textAt = (bytes: Uint8Array, from: number, to: number) => Buffer.from(bytes.subarray(from, to)).toString('latin1');

export const isHeic = (bytes: Uint8Array): boolean =>
  textAt(bytes, 4, 8) === 'ftyp' && HEIC_BRANDS.includes(textAt(bytes, 8, 12));

/** Refuses in words what may not be kept. The type is told by the first bytes, whatever `type` says. */
export async function checkSampleFile(type: Sample['type'], bytes: Uint8Array): Promise<void> {
  const isType = type === 'application/pdf' ? textAt(bytes, 0, 5) === '%PDF-' : isJpeg(bytes);
  if (!isType) throw new PlainError(WRONG_TYPE);
  if (bytes.length > MAX_SAMPLE_BYTES) throw new PlainError(TOO_LARGE);
  if (type !== 'application/pdf') {
    const side = longSide(bytes);
    if (!side) throw new PlainError(BAD_PICTURE);
    if (side > MAX_SIDE) throw new PlainError(TOO_MANY_PIXELS);
    return;
  }
  const pages = await countPages(bytes);
  if (pages > MAX_PAGES) {
    throw new PlainError(`That PDF has ${pages} pages. Save a copy with ${MAX_PAGES} or fewer, and add that.`);
  }
}

/** The window makes these, so a wrong one is a fault of the app. */
export function checkThumb(thumb: Uint8Array): void {
  if (!isJpeg(thumb) || thumb.length > MAX_THUMB) throw new Error('That is not a thumbnail');
}

/** The longer side of a JPEG in pixels, by its header. 0 if that does not say. */
function longSide(jpeg: Uint8Array): number {
  const view = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength);
  let at = 2; // after the mark of the start
  // Each part is 0xFF, its kind, and its length, which counts itself but not those two.
  while (at + 9 <= jpeg.length && jpeg[at] === 0xff) {
    const kind = jpeg[at + 1];
    if (kind === 0xff) {
      at++; // filling before a part
      continue;
    }
    // From C0 to CF they hold the size, but for these three, which are tables.
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
      return Math.max(view.getUint16(at + 5), view.getUint16(at + 7));
    }
    at += 2 + view.getUint16(at + 2);
  }
  return 0;
}

async function countPages(bytes: Uint8Array): Promise<number> {
  // Loaded only when there is a PDF, because it is large.
  const { getResolvedPDFJS } = await import('unpdf');
  const { getDocument } = await getResolvedPDFJS();
  // A copy, because the reader takes the buffer it is given for itself. 0: its warnings could name
  // what is in the file.
  const opening = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  try {
    return (await opening.promise).numPages;
  } catch (error) {
    throw new PlainError((error as Error).name === 'PasswordException' ? LOCKED_PDF : BAD_PDF);
  } finally {
    await opening.destroy();
  }
}
