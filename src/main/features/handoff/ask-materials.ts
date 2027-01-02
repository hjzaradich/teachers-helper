import type { Ask, HandoffInvoke } from '../../../shared/contract/handoff';
import { lessonOutlineInputSchema, type LessonOutlineInput } from '../../handoff/lesson-outline';
import { PlainError } from '../../plain-error';
import type { FeatureContext } from '../context';
import { listCourses } from '../library/library';
import type { Db } from '../../vault/db';
import type { HandoffParts } from '.';
import type { StoredJob } from './store';

// The text of her files, as it goes into a request.

type Materials = LessonOutlineInput['materials'];
type OutlineAsk = Extract<Ask, { type: 'lesson-outline' }>;

const materialSchema = lessonOutlineInputSchema.shape.materials.element;
/** The most characters of one file, of its title, and of all files of a request together. */
const MAX_EACH = materialSchema.shape.text.maxLength!;
const MAX_TITLE = materialSchema.shape.title.maxLength!;
const MAX_TOGETHER = 100_000;
/** The beginning of a file is of no use if it is shorter than this. */
const MIN_BEGINNING = 500;

/** The files whose text is in a request, as they were when it was made. One that is gone is on no list any more. */
export function filesBefore({ ask, job }: StoredJob): HandoffInvoke['handoff:getAsk'][1]['files'] {
  if (ask.type !== 'lesson-outline') return [];
  const { materials } = job.input as LessonOutlineInput;
  return ask.materialIds.map((materialId, i) => ({ materialId, name: materials[i]!.title, complete: materials[i]!.complete }));
}

export const namesBefore = (job: StoredJob | undefined): Map<string, string> =>
  new Map(job && filesBefore(job).map(({ materialId, name }) => [materialId, name]));

interface From extends Pick<FeatureContext, 'vault'>, Pick<HandoffParts, 'files'> {
  /** For files that are no longer in the library. */
  names: Map<string, string>;
  /** Asked for again, without a form. */
  again?: boolean;
}

/**
 * Reads what she ticked, one file after the other and in the order she ticked them. If all of it is too long, the later
 * files are cut. Throws a PlainError that names the file if one cannot go along: none is ever left out silently.
 */
export async function readMaterials({ unitId, materialIds }: OutlineAsk, { vault, files, names, again }: From): Promise<Materials> {
  /** As the library has it now. */
  const look = (id: string, nameBefore = names.get(id)) => {
    const file = vault.read((db) => findFile(db, id));
    if (file && file.unitId === unitId) return file;
    const name = file?.name ?? nameBefore;
    const named = name === undefined ? 'A file that you ticked' : `“${name}”`;
    throw new PlainError(
      again
        ? `${named} is no longer in this unit, so this cannot be asked again as it was. Fill in a new request without that file.`
        : `${named} is no longer in this unit. Ask without it, or put the file back and tick it again.`,
    );
  };

  const found: { file: ListedFile; text: string; complete: boolean }[] = [];
  let left = MAX_TOGETHER;
  for (const id of materialIds) {
    const { name } = look(id);
    const beginning = left > 0 ? await textOf({ vault, files }, id, `“${name}”`, Math.min(MAX_EACH, left)) : null;
    const file = look(id, name); // reading takes a while, and she can rename or move it meanwhile
    if (!beginning || (!beginning.complete && left < MIN_BEGINNING)) {
      throw new PlainError(
        `“${file.name}” does not fit any more, because the files before it leave too little of the ${MAX_TOGETHER.toLocaleString('en-US')} characters that can go. ` +
          'Ask without it, or without another of the files.',
      );
    }
    found.push({ file, ...beginning });
    left -= beginning.text.length;
  }

  const titles = titlesOf(found.map(({ file }) => file));
  return found.map(({ file, text, complete }, i) => {
    const material = materialSchema.safeParse({ title: titles[i], text, complete });
    if (material.success) return material.data;
    throw new PlainError(`“${file.name}” cannot go to Claude with this name. Give it a shorter one in Finder, and try again.`);
  });
}

interface ListedFile {
  name: string;
  folders: string[];
  unitId: string;
}

function findFile(db: Db, id: string): ListedFile | undefined {
  for (const { units } of listCourses(db)) {
    for (const unit of units) {
      const file = unit.materials.find((material) => material.id === id);
      if (file) return { name: file.name, folders: file.folders, unitId: unit.id };
    }
  }
  return undefined;
}

/** Their names. Those that share one also say their folder, as the form does, so that Claude can tell them apart. */
function titlesOf(files: ListedFile[]): string[] {
  const taken = new Set<string>();
  return files.map(({ name, folders }) => {
    const shared = files.filter((file) => file.name === name).length > 1;
    const whole = shared && folders.length > 0 ? `${name} in ${folders.join(' › ')}` : name;
    let title = shared ? within(MAX_TITLE, whole) : whole;
    for (let n = 2; taken.has(title); n++) title = within(MAX_TITLE, whole, ` (${n})`);
    taken.add(title);
    return title;
  });
}

/** Cut so that it fits with its end, and never through a character that takes two places. */
const within = (max: number, text: string, end = ''): string =>
  (text.length + end.length <= max ? text : text.slice(0, max - end.length).replace(/[\ud800-\udbff]$/, '')) + end;

async function textOf({ vault, files }: Pick<From, 'vault' | 'files'>, id: string, named: string, max: number) {
  let found;
  try {
    found = await files.textOf(id, max);
  } catch (error) {
    // She reads this after the unlock.
    if (vault.state() !== 'unlocked') throw new PlainError("Teacher's Helper was locked before this was added. Try again.");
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
