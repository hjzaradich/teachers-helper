import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { labRecordSchema } from '../../shared/lab-record';
import { getLab } from '../features/labs/labs';
import { labMarkdown, unreadableLab } from '../features/labs/markdown';
import { PlainError } from '../plain-error';
import { toCsv } from './csv';
import { Db, type SqlValue } from './db';
import { uniqueNames } from './export-all-names';
import { planPages } from './export-all-plans';
import { rubricPages } from './export-all-rubrics';
import { SAMPLES, studentsPart } from './export-all-students';

const DATABASE = 'database.sqlite';
const README = 'README.txt';
// So that a spreadsheet or a text editor reads the file as UTF-8.
const BOM = '\ufeff';

// What opens an encrypted file of the app has no place among files that are not encrypted.
const LEFT_OUT: Record<string, string> = { sample: 'key' };

interface ExportFile {
  /** Relative to the export folder, with forward slashes. */
  name: string;
  content: string | Uint8Array;
}

/** An export that was not finished, and whose folder, which is not encrypted, is still there. */
export class ExportLeftBehindError extends Error {
  override name = 'ExportLeftBehindError';

  /** `cause` ended the export, and `removal` kept the folder there. The message of each can hold a path. */
  constructor(cause: unknown, readonly removal: unknown) {
    super('A half-made export could not be removed', { cause });
  }
}

export interface OpenVault {
  /** The decrypted file of one work sample. One for which it throws a PlainError is left out. */
  readSample(id: string): Promise<Uint8Array>;
  /** Throws if the app has locked since the export began, also if it is open again. */
  checkOpen(): void;
}

/**
 * Writes everything, unencrypted, into a new folder in `targetDir`. The database is read before the
 * first await, so that it can be closed from then on. A lock at any time before the last file is written
 * ends the export. Whenever it ends early, the new folder is removed again.
 */
export async function exportAll(
  db: Db,
  targetDir: string,
  now: Date,
  appVersion: string,
  { readSample, checkOpen }: OpenVault,
): Promise<{ path: string; fileCount: number }> {
  const tables = tableFiles(db);
  const { files: labs, unreadable: unreadableLabs } = labFiles(db);
  const rubrics = rubricPages(db).map(({ name, text }) => ({ name: `rubrics/${name}`, content: BOM + text }));
  const plans = planPages(db);
  const [outlines, questions] = [plans.outlines, plans.questions].map((pages) => pages.map(({ name, text }) => ({ name, content: BOM + text }))) as [ExportFile[], ExportFile[]];
  const students = studentsPart(db);
  const stored = db.export();
  // From here on `db` is not used, as it can be closed.
  const database = { name: DATABASE, content: await withoutKeys(stored) };

  const time = `${two(now.getHours())}${two(now.getMinutes())}`;
  const folder = await makeNewFolder(targetDir, `Teacher's Helper export ${day(now)} ${time}`);
  let fileCount = 0;
  const write = async ({ name, content }: ExportFile) => {
    checkOpen();
    await writeFile(join(folder, name), content, { flag: 'wx' });
    fileCount++;
  };
  try {
    const pages = { labs, rubrics, outlines, questions };
    const folders = ['tables', ...Object.entries(pages).flatMap(([name, files]) => (files.length > 0 ? [name] : []))];
    for (const name of [...folders, ...students.folders]) await mkdir(join(folder, name));
    for (const file of [...tables, ...Object.values(pages).flat(), database]) await write(file);

    // One at a time, so that they are never all in memory.
    const unreadable = new Map<string, string>();
    const made = new Set<string>();
    for (const sample of students.samples) {
      const content = await orNull(readSample(sample.id));
      if (!content) {
        unreadable.set(sample.id, sample.name);
        continue;
      }
      for (const needed of [SAMPLES, sample.folder]) {
        if (!made.has(needed)) await mkdir(join(folder, needed));
        made.add(needed);
      }
      await write({ name: sample.name, content });
    }
    for (const { name, text } of students.pages(new Set(unreadable.keys()))) await write({ name, content: BOM + text });

    const has = { labs: labs.length > 0, rubrics: rubrics.length > 0, outlines: outlines.length > 0, questions: questions.length > 0, students: students.folders.length > 0, samples: made.size > 0 };
    const content = readmeText(tables, has, { labs: unreadableLabs, plans: plans.unreadable, samples: [...unreadable.values()] }, now, appVersion);
    await write({ name: README, content });
    checkOpen();
  } catch (error) {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch((removal) => {
      throw new ExportLeftBehindError(error, removal);
    });
    throw error;
  }
  return { path: folder, fileCount };
}

/** Null for a work sample that is damaged or missing. */
const orNull = (reading: Promise<Uint8Array>): Promise<Uint8Array | null> =>
  reading.catch((error) => {
    if (error instanceof PlainError) return null;
    throw error;
  });

/** Changed in a copy, never in the data itself. The bytes that are passed in are overwritten. */
async function withoutKeys(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = await Db.open(bytes).finally(() => bytes.fill(0));
  try {
    for (const [table, column] of Object.entries(LEFT_OUT)) copy.run(`UPDATE "${table}" SET "${column}" = x''`);
    copy.run('VACUUM'); // the file is not encrypted, so neither the keys nor anything she deleted may be left in it
    return copy.export();
  } finally {
    copy.close();
  }
}

/** One CSV file for every table, apart from the ones SQLite keeps for itself. */
function tableFiles(db: Db): ExportFile[] {
  const tables = db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite!_%' ESCAPE '!' ORDER BY name",
  );
  return tables.map(({ name }) => {
    const columns = db
      .all<{ name: string }>('SELECT name FROM pragma_table_info(?) ORDER BY cid', [name])
      .map((column) => column.name)
      .filter((column) => column !== LEFT_OUT[name]);
    const rows = db
      .all<Record<string, SqlValue>>(`SELECT * FROM "${name.replaceAll('"', '""')}"`)
      .map((row) => columns.map((column) => row[column]!));
    return { name: `tables/${name}.csv`, content: BOM + toCsv(columns, rows) };
  });
}

interface StoredLab {
  id: string;
  title: string;
  content: string;
}

/**
 * One page for every lab. Labs whose files would have the same name get a number. `unreadable` has the
 * names of the pages of damaged labs, which must not keep everything else from being exported.
 */
function labFiles(db: Db): { files: ExportFile[]; unreadable: string[] } {
  const unique = uniqueNames();
  const unreadable: string[] = [];
  const stored = db.all<StoredLab>('SELECT id, title, content FROM lab ORDER BY title COLLATE NOCASE, created_at, rowid');
  const files = stored.map((lab) => {
    const page = labPage(db, lab.id);
    const { fileName, text } = page ?? unreadableLab(lab.title, lab.content);
    const file = { name: `labs/${unique(fileName.replace(/\.md$/, ''))}.md`, content: BOM + text };
    if (!page) unreadable.push(file.name);
    return file;
  });
  return { files, unreadable };
}

/** Null if the lab is damaged. */
function labPage(db: Db, id: string): ReturnType<typeof labMarkdown> | null {
  try {
    const lab = getLab(db, id);
    // What is missing would otherwise be written as "undefined".
    labRecordSchema.parse(lab.content);
    return labMarkdown(lab);
  } catch {
    // Without the error, which can quote the lab.
    console.error('A lab could not be read for the export');
    return null;
  }
}

function readmeText(
  tables: ExportFile[],
  has: { labs: boolean; rubrics: boolean; outlines: boolean; questions: boolean; students: boolean; samples: boolean },
  unreadable: { labs: string[]; plans: string[]; samples: string[] },
  now: Date,
  appVersion: string,
): string {
  return [
    "Teacher's Helper export",
    `Made on ${day(now)} ${two(now.getHours())}:${two(now.getMinutes())} with Teacher's Helper ${appVersion}.`,
    '',
    'These files are not encrypted. Anyone who can open this folder can read them.',
    '',
    'What is here:',
    '',
    ...tables.map(({ name }) => `${name}  -  one table, for a spreadsheet such as Numbers or Excel`),
    ...(has.students
      ? ['students/  -  one page for each student, in a folder for each class. A student in two classes has a page in both']
      : []),
    ...(has.samples ? ['work samples/  -  the work samples, as pictures and PDFs, in a folder for each student'] : []),
    ...(has.rubrics ? ['rubrics/  -  one page for each rubric'] : []),
    ...(has.labs ? ['labs/  -  one page for each lab, for a text editor such as TextEdit or Notepad'] : []),
    ...(has.outlines ? ['outlines/  -  one page for each lesson outline'] : []),
    ...(has.questions ? ['questions/  -  one page for each set of hooks and check-in questions, with the answers'] : []),
    `${DATABASE}  -  all of the tables together, as an SQLite database`,
    `${README}  -  this page`,
    '',
    `${DATABASE} is an exact copy of the data, apart from one thing: the app encrypts each work sample with a`,
    'key of its own, and those keys are left out, there and in tables/sample.csv. Nothing here needs them, and',
    'with them someone could open the encrypted work samples in the app or in a backup.',
    'In the CSV files, some cells start with an apostrophe (\') that is not in the data: it is put in front of',
    'text that begins with =, +, -, @, a tab or a line break, so that a spreadsheet shows the text and does not',
    'run it as a formula.',
    'Text that is only a number gets no apostrophe.',
    '',
    ...(unreadable.labs.length > 0
      ? ['These labs could not be read, so their pages hold the text as it is stored:', '', ...unreadable.labs, '']
      : []),
    ...(unreadable.plans.length > 0
      ? ['These outlines and question sets could not be read, so they are only in the tables, as they are stored:', '', ...unreadable.plans, '']
      : []),
    ...(unreadable.samples.length > 0
      ? ['These work samples could not be read, or were deleted while this export was made, so they are not in this export:', '', ...unreadable.samples, '']
      : []),
  ].join('\n');
}

/** Makes `name` in `parent`, or `name 2`, `name 3` and so on if that is taken. `parent` must exist. */
async function makeNewFolder(parent: string, name: string): Promise<string> {
  for (let n = 1; ; n++) {
    const folder = join(parent, n === 1 ? name : `${name} ${n}`);
    try {
      await mkdir(folder);
      return folder;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

const two = (n: number) => String(n).padStart(2, '0');

const day = (time: Date) => `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
