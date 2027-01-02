// What may be kept as a work sample. The window checks too, but only here does it count.
import type { Sample } from '../../../shared/contract/samples';
import { PlainError } from '../../plain-error';

const MB = 1024 * 1024;
const MAX_MB = 10;
const MAX_PAGES = 50;
// A JPEG of 600 pixels is far smaller.
const MAX_THUMB = MB;
const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];

/** As many of the first bytes as `isHeic` looks at. */
export const HEIC_HEAD = 12;

export const BAD_PICTURE = 'That picture cannot be read. It may be damaged.';
const BAD_PDF = 'That PDF cannot be read. It may be damaged.';
const LOCKED_PDF = 'That PDF is locked with a password. Save a copy without one, and add that.';
const WRONG_TYPE = 'That file cannot be used. Add a picture (PNG, JPEG or HEIC) or a PDF.';

const isJpeg = (bytes: Uint8Array) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
const textAt = (bytes: Uint8Array, from: number, to: number) => Buffer.from(bytes.subarray(from, to)).toString('latin1');

export const isHeic = (bytes: Uint8Array): boolean =>
  textAt(bytes, 4, 8) === 'ftyp' && HEIC_BRANDS.includes(textAt(bytes, 8, 12));

/** Refuses in words what may not be kept. The type is told by the first bytes, whatever `type` says. */
export async function checkSampleFile(type: Sample['type'], bytes: Uint8Array): Promise<void> {
  const isType = type === 'application/pdf' ? textAt(bytes, 0, 5) === '%PDF-' : isJpeg(bytes);
  if (!isType) throw new PlainError(WRONG_TYPE);
  if (bytes.length > MAX_MB * MB) {
    throw new PlainError(`That file is larger than ${MAX_MB} MB. Make a smaller copy, and add that.`);
  }
  if (type !== 'application/pdf') return;
  const pages = await countPages(bytes);
  if (pages > MAX_PAGES) {
    throw new PlainError(`That PDF has ${pages} pages. Save a copy with ${MAX_PAGES} or fewer, and add that.`);
  }
}

/** The window makes these, so a wrong one is a fault of the app. */
export function checkThumb(thumb: Uint8Array): void {
  if (!isJpeg(thumb) || thumb.length > MAX_THUMB) throw new Error('That is not a thumbnail');
}

async function countPages(bytes: Uint8Array): Promise<number> {
  // Loaded only when there is a PDF, because it is large.
  const { getDocumentProxy } = await import('unpdf');
  try {
    // A copy, because the reader takes the buffer it is given for itself. 0: its warnings could name
    // what is in the file.
    const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
    const pages = pdf.numPages;
    await pdf.loadingTask.destroy();
    return pages;
  } catch (error) {
    throw new PlainError((error as Error).name === 'PasswordException' ? LOCKED_PDF : BAD_PDF);
  }
}
