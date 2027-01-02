import { rubricDraftInputSchema } from '../../handoff/rubric-draft';
import { PlainError } from '../../plain-error';
import { finder, readFile, type DirectionsFile, type From, type RubricAsk } from './ask-materials';
import { attachmentNames } from './folder';
import type { JobFile } from './store';

/** The most characters that go as text. */
const MAX_TEXT = rubricDraftInputSchema.shape.directions.maxLength!;
export const TOO_LONG = `has more than ${MAX_TEXT.toLocaleString('en-US')} characters`;
/** The biggest file that goes along. */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

const OR_PASTE = 'Use a smaller file, or paste the directions.';
const TOO_BIG: Record<DirectionsFile['as'], string> = {
  'no-text': `has no text that can be read, so the file itself would have to go, and it is larger than 20 MB. ${OR_PASTE}`,
  'too-long': `${TOO_LONG}, so the file itself would have to go, and it is larger than 20 MB. ${OR_PASTE}`,
  text: 'is larger than 20 MB, so the file itself cannot go. Take off the tick at “Send the file itself too”, or use a smaller file.',
};

interface Directions {
  /** Empty if they are in an attached file. */
  directions: string;
  files: JobFile[];
  /** To be kept with the form. */
  file?: DirectionsFile;
}

/**
 * The directions that she pasted, or those in her file: as text if all of it fits, and otherwise the file itself.
 * Half of them would make a wrong rubric. Throws a PlainError if there are none, or if the file cannot go along.
 */
export async function readDirections({ unitId, materialId, sendFile, input }: RubricAsk, from: From): Promise<Directions> {
  if (materialId === null) {
    if (input.directions.trim() === '') {
      throw new PlainError('A rubric needs the directions. Paste them, or choose the file that has them.');
    }
    return { directions: input.directions, files: [] };
  }

  const look = finder(unitId, from, {
    unnamed: 'The file that you chose',
    instead: 'Choose another file, or put this one back and choose it again.',
  });
  const { name } = look(materialId);
  const found = await readFile(from.vault, name, () => from.files.textOf(materialId, MAX_TEXT));
  const as = found === null ? 'no-text' : found.complete ? 'text' : 'too-long';
  const goes = sendFile || as !== 'text';
  if (goes) {
    const { bytes } = await readFile(from.vault, name, () => from.files.pathOf(materialId));
    if (bytes === 0) throw new PlainError(`“${name}” is empty. Use another file, or paste the directions.`);
    if (bytes > MAX_ATTACHMENT_BYTES) throw new PlainError(`“${name}” ${TOO_BIG[as]}`);
  }
  const file = look(materialId, name); // reading takes a while, and she can rename or move it meanwhile
  return {
    directions: as === 'text' ? found!.text : '',
    files: goes ? [{ name: attachmentNames([file.name])[0]!, materialId }] : [],
    file: { name: file.name, as },
  };
}
