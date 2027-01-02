import type { Ask, HandoffInvoke } from '../../../shared/contract/handoff';
import { lessonOutlineInputSchema, type LessonOutlineInput } from '../../handoff/lesson-outline';
import { PlainError } from '../../plain-error';
import type { FeatureContext } from '../context';
import { listCourses } from '../library/library';
import type { Db } from '../../vault/db';
import type { HandoffParts } from '.';
import type { StoredJob } from './store';

// Her files, as they go into a request.

type Materials = LessonOutlineInput['materials'];
type OutlineAsk = Extract<Ask, { type: 'lesson-outline' }>;

const materialSchema = lessonOutlineInputSchema.shape.materials.element;
/** The most characters of one file, of its title, and of all files of a request together. */
const MAX_EACH = materialSchema.shape.text.maxLength!;
const MAX_TITLE = materialSchema.shape.title.maxLength!;
const MAX_TOGETHER = 100_000;
/** The beginning of a file is of no use if it is shorter than this. */
const MIN_BEGINNING = 500;

/** What became of the file with the directions for a rubric. */
export interface DirectionsFile {
  name: string;
  /** It went as text, or as it is because it has no text that can be read, or too much of it. */
  as: 'text' | 'no-text' | 'too-long';
  /** If the file itself goes: by this it is known again when it is sent. */
  version?: { bytes: number; changedMs: number };
}

export type RubricAsk = Extract<Ask, { type: 'rubric-draft' }>;
/** Kept with the form, because nothing else in a job names a file that went as text. No window gets it. */
export type KeptRubricAsk = RubricAsk & { file?: DirectionsFile };

export const directionsFile = (ask: Ask): DirectionsFile | undefined => (ask.type === 'rubric-draft' ? (ask as KeptRubricAsk).file : undefined);

/** The form as she filled it in. */
export function formBefore({ ask }: StoredJob): Ask {
  if (ask.type !== 'rubric-draft') return ask;
  const { type, unitId, input, materialId, sendFile } = ask;
  return { type, unitId, input, materialId, sendFile };
}

/** The files that a request was made from, as they were then. One that is gone is on no list any more. */
export function filesBefore({ ask, job }: StoredJob): HandoffInvoke['handoff:getAsk'][1]['files'] {
  if (ask.type === 'rubric-draft') {
    const file = directionsFile(ask);
    return file && ask.materialId !== null ? [{ materialId: ask.materialId, name: file.name, complete: true }] : [];
  }
  if (ask.type !== 'lesson-outline') return [];
  const { materials } = job.input as LessonOutlineInput;
  return ask.materialIds.map((materialId, i) => ({ materialId, name: materials[i]!.title, complete: materials[i]!.complete }));
}

export const namesBefore = (job: StoredJob | undefined): Map<string, string> =>
  new Map(job && filesBefore(job).map(({ materialId, name }) => [materialId, name]));

export interface From extends Pick<FeatureContext, 'vault'>, Pick<HandoffParts, 'files'> {
  /** For files that are no longer in the library. */
  names: Map<string, string>;
  /** Asked for again, without a form. */
  again?: boolean;
}

/**
 * Looks a file up, as the library has it now. Throws a PlainError that names it if it is not in the unit any more:
 * `unnamed` is for one whose name nobody knows, and `instead` says what she can do.
 */
export function finder(unitId: string | null, { vault, names, again }: Omit<From, 'files'>, { unnamed, instead }: { unnamed: string; instead: string }) {
  return (id: string, nameBefore = names.get(id)): ListedFile => {
    const file = vault.read((db) => findFile(db, id));
    if (file && file.unitId === unitId) return file;
    const name = file?.name ?? nameBefore;
    const named = name === undefined ? unnamed : `“${name}”`;
    throw new PlainError(
      again
        ? `${named} is no longer in this unit, so this cannot be asked again as it was. Fill in a new request without that file.`
        : `${named} is no longer in this unit. ${instead}`,
    );
  };
}

/**
 * Reads what she ticked, one file after the other and in the order she ticked them. If all of it is too long, the later
 * files are cut. Throws a PlainError that names the file if one cannot go along: none is ever left out silently.
 */
export async function readMaterials({ unitId, materialIds }: OutlineAsk, from: From): Promise<Materials> {
  const look = finder(unitId, from, { unnamed: 'A file that you ticked', instead: 'Ask without it, or put the file back and tick it again.' });
  const found: { file: ListedFile; text: string; complete: boolean }[] = [];
  let left = MAX_TOGETHER;
  for (const id of materialIds) {
    const { name } = look(id);
    const beginning = left > 0 ? await textOf(from, id, name, Math.min(MAX_EACH, left)) : null;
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

async function textOf({ vault, files }: From, id: string, name: string, max: number) {
  const found = await readFile(vault, name, () => files.textOf(id, max));
  if (found === null) {
    throw new PlainError(`“${name}” has no text that can be read. It may be a scan or a picture, or have a password. Ask without it, or use another file.`);
  }
  return found;
}

/** Whatever goes wrong with a file is told with its name, and never logged with it. `before` is what a lock kept from happening. */
export async function readFile<T>(vault: From['vault'], name: string, read: () => Promise<T>, before = 'added'): Promise<T> {
  try {
    return await read();
  } catch (error) {
    // She reads this after the unlock.
    if (vault.state() !== 'unlocked') throw new PlainError(`Teacher's Helper was locked before this was ${before}. Try again.`);
    if (error instanceof PlainError) throw new PlainError(`“${name}”: ${error.message}`);
    // The rest of it can name the file.
    console.error('A teaching file could not be read:', (error as NodeJS.ErrnoException).code);
    throw new PlainError(`“${name}”: This file could not be read. Try again.`);
  }
}
