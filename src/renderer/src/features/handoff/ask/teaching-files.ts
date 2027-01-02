import type { Material } from '../../../../../shared/contract/library';
import { DIRECTIONS_FILE, FILE_LIMITS } from './limits';

// What can be told about a file without reading it. Whether a PDF is a scan, only the main process finds out.

/** What the library reads the text of. A test holds this to it. */
const WITH_TEXT = /^(pdf|docx|docm|pptx|pptm|ppsx|txt|md|csv|html|htm)$/;
/** Each byte of these is part of the text. */
const PLAIN_TEXT = /^(txt|md|csv)$/;
const DOCUMENTS = /^(docx?|dotx?|rtf|rtfd|odt|pages|pptx?|ppsx?|pps|potx?|odp|key|xlsx?|xlsm|ods|numbers)$/;

type File = Pick<Material, 'name' | 'bytes'>;

const typeOf = ({ name }: File): string => /.\.([^.]*)$/s.exec(name)?.[1]!.toLowerCase() ?? '';

/** Why no text can come from a file, or null if it may have some. */
export function whyNoText(file: File): string | null {
  const type = typeOf(file);
  if (!WITH_TEXT.test(type)) {
    return DOCUMENTS.test(type)
      ? 'The app cannot read this kind of file. Save it as a PDF and tick that.'
      : 'The app cannot read any text in this kind of file.';
  }
  return file.bytes === 0 ? 'This file is empty.' : null;
}

/** No character takes more than three bytes, so beyond that plain text is too long for sure. */
export const isSurelyCut = (file: File): boolean => PLAIN_TEXT.test(typeOf(file)) && file.bytes > FILE_LIMITS.each * 3;

/** Why a file cannot bring the directions for a rubric, neither as text nor as it is, to follow the name of the field. Or null if it may. */
export function whyCannotGo(file: File): string | null {
  if (file.bytes === 0) return 'is a file that is empty. Choose another one';
  // One with text can be big and have little of it.
  const isTooBig = whyNoText(file) !== null && file.bytes > DIRECTIONS_FILE.megabytes * 1024 * 1024;
  return isTooBig ? `is a file that is larger than ${DIRECTIONS_FILE.megabytes} MB. Choose a smaller one, or paste the directions` : null;
}
