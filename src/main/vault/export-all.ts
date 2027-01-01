import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getLab, listLabs } from '../features/labs/labs';
import { labMarkdown } from '../features/labs/markdown';
import { toCsv } from './csv';
import type { Db, SqlValue } from './db';

const DATABASE = 'database.sqlite';
const README = 'README.txt';
// So that a spreadsheet reads the file as UTF-8.
const BOM = '\ufeff';

interface ExportFile {
  /** Relative to the export folder, with forward slashes. */
  name: string;
  content: string | Uint8Array;
}

/**
 * Writes everything, unencrypted, into a new folder in `targetDir`. The database is read before the
 * first await, so a lock cannot interrupt it. If writing fails, the new folder is removed again.
 */
export async function exportAll(
  db: Db,
  targetDir: string,
  now: Date,
  appVersion: string,
): Promise<{ path: string; fileCount: number }> {
  const tables = tableFiles(db);
  const labs = labFiles(db);
  const database = { name: DATABASE, content: db.export() };
  const readme = { name: README, content: readmeText(tables, labs.length > 0, now, appVersion) };
  const files: ExportFile[] = [...tables, ...labs, database, readme];

  const time = `${two(now.getHours())}${two(now.getMinutes())}`;
  const folder = await makeNewFolder(targetDir, `Teacher's Helper export ${day(now)} ${time}`);
  try {
    await mkdir(join(folder, 'tables'));
    if (labs.length > 0) await mkdir(join(folder, 'labs'));
    for (const { name, content } of files) await writeFile(join(folder, name), content, { flag: 'wx' });
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch((left) =>
      console.error('A half-made export could not be removed', left),
    );
    throw error;
  }
  return { path: folder, fileCount: files.length };
}

/** One CSV file for every table, apart from the ones SQLite keeps for itself. */
function tableFiles(db: Db): ExportFile[] {
  const tables = db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite!_%' ESCAPE '!' ORDER BY name",
  );
  return tables.map(({ name }) => {
    const columns = db
      .all<{ name: string }>('SELECT name FROM pragma_table_info(?) ORDER BY cid', [name])
      .map((column) => column.name);
    const rows = db
      .all<Record<string, SqlValue>>(`SELECT * FROM "${name.replaceAll('"', '""')}"`)
      .map((row) => columns.map((column) => row[column]!));
    return { name: `tables/${name}.csv`, content: BOM + toCsv(columns, rows) };
  });
}

/** One page for every lab. Labs whose files would have the same name get a number. */
function labFiles(db: Db): ExportFile[] {
  const taken = new Set<string>();
  return listLabs(db).map(({ id }) => {
    const { fileName, text } = labMarkdown(getLab(db, id));
    const base = fileName.replace(/\.md$/, '');
    let name = base;
    for (let n = 2; taken.has(asOnDisk(name)); n++) name = `${base} ${n}`;
    taken.add(asOnDisk(name));
    return { name: `labs/${name}.md`, content: text };
  });
}

/** Equal for two names that a Mac takes for the same file: it ignores case and how accents are stored. */
const asOnDisk = (name: string) => name.normalize('NFD').toUpperCase().toLowerCase().normalize('NFD');

function readmeText(tables: ExportFile[], hasLabs: boolean, now: Date, appVersion: string): string {
  return [
    "Teacher's Helper export",
    `Made on ${day(now)} ${two(now.getHours())}:${two(now.getMinutes())} with Teacher's Helper ${appVersion}.`,
    '',
    'These files are not encrypted. Anyone who can open this folder can read them.',
    '',
    'What is here:',
    '',
    ...tables.map(({ name }) => `${name}  -  one table, for a spreadsheet such as Numbers or Excel`),
    ...(hasLabs ? ['labs/  -  one page for each lab, for a text editor such as TextEdit or Notepad'] : []),
    `${DATABASE}  -  all of the tables together, as an SQLite database`,
    `${README}  -  this page`,
    '',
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
