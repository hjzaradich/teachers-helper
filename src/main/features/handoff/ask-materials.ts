import type { Ask } from '../../../shared/contract/handoff';
import { lessonOutlineInputSchema, type LessonOutlineInput } from '../../handoff/lesson-outline';
import { PlainError } from '../../plain-error';
import type { FeatureContext } from '../context';
import { listCourses } from '../library/library';
import type { HandoffParts } from '.';
import type { StoredJob } from './store';

// The text of her files, as it goes into a request.

type Materials = LessonOutlineInput['materials'];
type OutlineAsk = Extract<Ask, { type: 'lesson-outline' }>;

const materialSchema = lessonOutlineInputSchema.shape.materials.element;
/** The most characters of one file, and of all files of a request together. */
const MAX_EACH = materialSchema.shape.text.maxLength!;
const MAX_TOGETHER = 100_000;

/** What the files of a request were called when it was made, by their id. One that is gone is on no list any more. */
export function namesBefore(job: StoredJob | undefined): Map<string, string> {
  if (job?.ask.type !== 'lesson-outline') return new Map();
  const { materials } = job.job.input as LessonOutlineInput;
  return new Map(job.ask.materialIds.map((id, i) => [id, materials[i]!.title]));
}

interface From extends Pick<FeatureContext, 'vault'>, Pick<HandoffParts, 'files'> {
  /** For files that are no longer in the library. */
  names: Map<string, string>;
}

/**
 * Reads what she ticked, one file after the other and in the order she ticked them. If all of it is too long, the later
 * files are cut. Throws a PlainError that names the file if one cannot go along: none is ever left out silently.
 */
export async function readMaterials({ unitId, materialIds }: OutlineAsk, { vault, files, names }: From): Promise<Materials> {
  const listed = new Map(
    vault
      .read(listCourses)
      .flatMap(({ units }) => units)
      .flatMap((unit) => unit.materials.map(({ id, name }) => [id, { name, unitId: unit.id }] as const)),
  );
  const materials: Materials = [];
  let left = MAX_TOGETHER;
  for (const id of materialIds) {
    const file = listed.get(id);
    const title = file?.name ?? names.get(id);
    const named = title === undefined ? 'A file that you ticked' : `“${title}”`;
    if (title === undefined || file?.unitId !== unitId) {
      throw new PlainError(`${named} is no longer in this unit. Ask without it, or put the file back and tick it again.`);
    }
    const found = left > 0 ? await textOf(files, id, named, Math.min(MAX_EACH, left)) : null;
    if (!found?.text) {
      throw new PlainError(
        `${named} does not fit any more, because the files before it already fill the ${MAX_TOGETHER.toLocaleString('en-US')} characters that can go. ` +
          'Ask without it, or without another of the files.',
      );
    }
    const material = materialSchema.safeParse({ title, ...found });
    if (!material.success) {
      throw new PlainError(`${named} cannot go to Claude with this name. Give it a shorter one in Finder, and try again.`);
    }
    materials.push(material.data);
    left -= material.data.text.length;
  }
  return materials;
}

async function textOf(files: From['files'], id: string, named: string, max: number) {
  let found;
  try {
    found = await files.textOf(id, max);
  } catch (error) {
    if (error instanceof PlainError) throw new PlainError(`${named}: ${error.message}`);
    // The rest of it can name the file.
    console.error('A teaching file could not be read:', (error as NodeJS.ErrnoException).code);
    throw new PlainError(`${named}: This file could not be read. Try again.`);
  }
  if (found === null) {
    throw new PlainError(`${named} has no text that can be read. It may be a scan or a picture, or have a password. Ask without it, or use another file.`);
  }
  return found;
}
