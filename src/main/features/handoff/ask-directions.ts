import { stat } from 'node:fs/promises';
import { rubricDraftInputSchema } from '../../handoff/rubric-draft';
import { PlainError } from '../../plain-error';
import { directionsFile, finder, readFile, type DirectionsFile, type From, type RubricAsk } from './ask-materials';
import { attachmentNames } from './folder';
import type { JobFile, StoredJob } from './store';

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
  // Before its text is read, so that a change in between is found when it is sent.
  const version = await readFile(from.vault, name, () => versionOf(from.files, materialId));
  const found = await readFile(from.vault, name, () => from.files.textOf(materialId, MAX_TEXT));
  const as = found === null ? 'no-text' : found.complete ? 'text' : 'too-long';
  const goes = sendFile || as !== 'text';
  if (goes) {
    if (version.bytes === 0) throw new PlainError(`“${name}” is empty. Use another file, or paste the directions.`);
    if (version.bytes > MAX_ATTACHMENT_BYTES) throw new PlainError(`“${name}” ${TOO_BIG[as]}`);
  }
  const file = look(materialId, name); // reading takes a while, and she can rename or move it meanwhile
  return {
    directions: as === 'text' ? found!.text : '',
    files: goes ? [{ name: attachmentNames([file.name])[0]!, materialId }] : [],
    file: { name: file.name, as, ...(goes && { version }) },
  };
}

async function versionOf(files: From['files'], materialId: string): Promise<NonNullable<DirectionsFile['version']>> {
  const { path, bytes } = await files.pathOf(materialId);
  return { bytes, changedMs: (await stat(path)).mtimeMs };
}

/**
 * Why a request cannot be sent with its file, or null. The file is copied only then, and by then it can be another one
 * than she looked at, or too big.
 */
export async function whyNotSent({ ask, state }: StoredJob, { vault, files }: Pick<From, 'vault' | 'files'>): Promise<string | null> {
  const file = directionsFile(ask);
  if (state !== 'outbox' || ask.type !== 'rubric-draft' || ask.materialId === null || !file?.version) return null;
  const { materialId } = ask;
  try {
    const now = await readFile(vault, file.name, () => versionOf(files, materialId), 'sent');
    if (now.bytes === file.version.bytes && now.changedMs === file.version.changedMs) return null;
    return `“${file.name}” has changed since you added this request. Look at the file, then choose Change at the request, and Save the change.`;
  } catch (error) {
    if (error instanceof PlainError) return error.message;
    throw error;
  }
}
