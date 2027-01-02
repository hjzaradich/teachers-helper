import type { SamplesInvoke } from '../../../../shared/contract/samples';
import { invoke } from '../../api';
import { pdfThumb, prepareImage } from '../../sample-image';

const MAX_PDF_MB = 10;
const WRONG_TYPE = 'This kind of file cannot be used. Add a picture (PNG, JPEG or HEIC) or a PDF.';
const UNREADABLE = 'This could not be read. Add a file that is on this computer, not a folder.';
const NOT_ON_DISK = 'This is not a file on this computer yet. Save it first, then add it.';
const TOO_LARGE = `This PDF is larger than ${MAX_PDF_MB} MB. Make a smaller copy, and add that.`;

type Prepared = Pick<SamplesInvoke['samples:add'][0], 'type' | 'bytes' | 'thumb'>;

/** By the first bytes, because a name can say anything. */
function kindOf(head: Uint8Array): 'picture' | 'heic' | 'pdf' | null {
  const text = String.fromCharCode(...head);
  if (text.startsWith('\xff\xd8\xff') || text.startsWith('\x89PNG\r\n\x1a\n')) return 'picture';
  if (text.startsWith('%PDF-')) return 'pdf';
  return /^.{4}ftyp(he|mif1|msf1)/s.test(text) ? 'heic' : null;
}

const read = async (file: Blob): Promise<Uint8Array> => {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new Error(UNREADABLE);
  }
};

/** Gets a file ready to be stored. The messages of its errors are for her to read. */
export async function prepare(file: File): Promise<Prepared> {
  switch (kindOf(await read(file.slice(0, 12)))) {
    case 'picture':
      // However large: it is made smaller first.
      return { type: 'image/jpeg', ...(await prepareImage(file)) };
    case 'heic': {
      const [path] = window.th.pathsOf([file]);
      if (!path) throw new Error(NOT_ON_DISK);
      const jpeg = await invoke('samples:readHeic', { path });
      return { type: 'image/jpeg', ...(await prepareImage(new Blob([new Uint8Array(jpeg)]))) };
    }
    case 'pdf': {
      if (file.size > MAX_PDF_MB * 1024 * 1024) throw new Error(TOO_LARGE);
      const bytes = await read(file);
      return { type: 'application/pdf', bytes, thumb: await pdfThumb(bytes) };
    }
    default:
      throw new Error(WRONG_TYPE);
  }
}
