// Deleting all student data: the rows first, saved, and then every file in the app's own folder that
// still holds them, and with them the old backups if she asks.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { PeopleInvoke } from '../../../shared/contract/people';
import { broadcast } from '../../ipc/register';
import { logFailure } from '../../failures';
import { PlainError } from '../../plain-error';
import { removeFile } from '../../vault/atomic-write';
import { owedFile, readOwed } from '../../vault/attachments';
import { BACKUP_LIMIT_MS, type Backups } from '../../vault/backup';
import type { Db } from '../../vault/db';
import { renewBackups } from '../../vault/renew-backups';
import type { Clock } from '../../vault/snapshots';
import type { Vault } from '../../vault/vault';
import type { AttachmentStore } from '../context';

const CHANGED_TABLES = [
  'class', 'student', 'enrolment', 'seat', 'keep_apart', 'picked', 'group_member', 'note', 'note_draft', 'contact',
  'assignment', 'assignment_class', 'score', 'criterion_score', 'comment_use', 'sample', 'conference_sheet', 'task',
  'draft', 'app_value',
];
/**
 * In app_value from when the rows go until nothing is left to remove, so that a deletion that was cut
 * short can be told of. 'backups' if the old backups are still to go, and 'copies' if only files here are.
 * Once the deletion is saved, the moment of that save and the moment the rows went follow, each after a
 * space: until then the data file still holds the students, and so does a backup made from it.
 */
const UNFINISHED = 'deletion-unfinished';
/** A sample's file or thumbnail, whole or half written. The first group is the sample's id. */
const SAMPLE_FILE = /^([A-Za-z0-9_-]{1,80})(\.thumb)?\.tha(\.tmp)?$/;

const NOT_SAVED =
  'The deletion could not be saved on this computer. Check that it has free space, then press Finish deleting.';
const BUSY = 'Your student data is already being deleted. Wait for it to finish.';
const BACKUPS_OWED = 'Your earlier backups were not deleted, so they may still hold student data.';
const SAMPLES_LEFT = 'Some work sample files on this Mac could not be deleted.';
const SET_ASIDE_LEFT =
  "Some older copies in the app's own folder on this Mac, such as the one from before a restore, could not be deleted.";
const SNAPSHOTS_LEFT = 'The recent copies that the app keeps on this Mac could not be replaced, and may still hold it.';

type Left = 'backups' | 'copies';

interface Unfinished {
  left: Left;
  /** When the deletion was first saved, and when the rows went. Undefined in a note that does not say. */
  at: string | undefined;
  since: string | undefined;
}

function readNote(db: Db): Unfinished | null {
  const kept = db.get<{ value: string }>('SELECT value FROM app_value WHERE key = ?', [UNFINISHED]);
  if (!kept) return null;
  const [left, at, since = at] = kept.value.split(' ');
  return { left: left as Left, at, since };
}

/**
 * Whether the data holds something of hers that says it was made before the deletion, which only a clock
 * that was set back can do: the deletion left no student.
 */
const datedBefore = (db: Db, at: string) =>
  !!db.get(
    `SELECT 1 FROM student WHERE practice = 0 AND created_at < ?
     UNION ALL SELECT 1 FROM note JOIN student ON student.id = note.student_id WHERE student.practice = 0 AND note.at < ?`,
    [at, at],
  );

/**
 * Takes out every student and all that hangs on them, which the database does, and what is typed and
 * not saved. Says whether old backups are to go, now or from a time before. To be called inside a
 * transaction.
 */
function deleteStudentRows(db: Db, backupsToo: boolean): boolean {
  db.run('DELETE FROM student');
  db.run('UPDATE assignment_class SET final_at = NULL');
  // A draft can name a student without referring to them. Only those of her teaching are known not to.
  db.run(`DELETE FROM draft WHERE ${TEACHING_DRAFTS.map(() => 'instr(key, ?) <> 1').join(' AND ')}`, TEACHING_DRAFTS);
  const backupsOwed = backupsToo || readNote(db)?.left === 'backups';
  db.run('INSERT INTO app_value(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
    UNFINISHED, backupsOwed ? 'backups' : 'copies',
  ]);
  return backupsOwed;
}

/** What the keys of unfinished labs, rubrics, outlines and question sets begin with. */
const TEACHING_DRAFTS = ['lab:', 'rubric:', 'outline:', 'questions:'];

interface DeleteAllOptions {
  vault: Pick<
    Vault,
    | 'verifyPasscode' | 'read' | 'write' | 'flush' | 'removeSetAside' | 'renewSnapshots' | 'saveForCopy' | 'state' | 'on'
    | 'once'
  >;
  attachments: AttachmentStore;
  attachmentsDir: string;
  backups: Pick<Backups, 'run' | 'list' | 'removeAll' | 'whileKeeping'>;
  backupDir(): string;
  clock: Clock;
  /** How long to wait for the backup folder, for each of the two things done there. */
  backupLimitMs?: number;
}

type Request = PeopleInvoke['students:deleteAll'][0];

/**
 * What answers `students:deleteAll` and the three channels about a deletion that has not finished. One
 * at a time.
 */
export function studentDataDeleter(options: DeleteAllOptions) {
  let running = false;
  const dating = savedDate(options);

  const kept = () => options.vault.read(readNote);

  /** What an earlier deletion still owes. Nothing while one is running, which may yet finish it. */
  const left = (): PeopleInvoke['students:deletionLeft'][1] => {
    const owed = kept();
    return { left: running ? null : (owed?.left ?? null) };
  };

  /** To ask again what is left: the data may not have changed at the end. */
  const tellLeft = () => broadcast('data:changed', { tables: ['app_value'] });

  const withPasscode = async (passcode: string, work: () => Promise<void>): Promise<{ ok: boolean }> => {
    if (running) throw new PlainError(BUSY);
    if (!options.vault.verifyPasscode(passcode)) return { ok: false };
    running = true;
    try {
      await work();
      return { ok: true };
    } finally {
      running = false;
      tellLeft();
    }
  };

  const remove = ({ passcode, backupsToo }: Request) =>
    withPasscode(passcode, () => deleteAll(options, dating, backupsToo));

  /**
   * Removes only what a deletion left behind: never a row, and no backup made since, as she may have
   * added students.
   */
  const finish = ({ passcode }: PeopleInvoke['students:finishDeletion'][0]) =>
    withPasscode(passcode, async () => {
      const owed = kept();
      if (!owed) return;
      const backups = owed.left === 'backups';
      await removeLeftovers(options, dating, { replace: backups, backupsOwed: backups, finishing: owed });
    });

  /** Takes the note away, and leaves what was not removed where it is. */
  const leave = (): void => {
    if (running) throw new PlainError(BUSY);
    options.vault.write(dropNote, ['app_value']);
    dating.forget();
    tellLeft();
  };

  return { remove, finish, leave, left };
}

/**
 * Writes the moment of a deletion into its note at the first save that works, whoever asks for it: this,
 * or the next try by itself. Until then only this remembers that the deletion is not saved.
 */
function savedDate({ vault, clock }: DeleteAllOptions) {
  /** Of the last deletion: when the rows went, and once it is saved when that was. */
  let since: string | undefined;
  let at: string | undefined;
  /** To be called after a save that worked. Returns the moments, which the first call writes. */
  const saved = () => {
    if (!since) return undefined;
    if (!at) {
      const moments = `${(at = clock.now().toISOString())} ${since}`;
      whenUnlocked(vault, (db) => {
        const left = readNote(db)?.left;
        if (left) writeNote(db, `${left} ${moments}`);
      });
    }
    return { at, since };
  };
  // A save that was under way may be of older data, so one more is asked for, which ends after it.
  const unsaved = () => (at ? undefined : since);
  vault.on('saved', () => void (unsaved() && vault.flush().then(saved, () => {})));
  return {
    saved,
    /** When the rows went, if the deletion is in memory only. */
    unsaved,
    rowsWent: () => {
      since = clock.now().toISOString();
      at = undefined;
    },
    forget: () => void (since = undefined),
  };
}

type Dating = ReturnType<typeof savedDate>;

async function deleteAll(options: DeleteAllOptions, dating: Dating, backupsToo: boolean): Promise<void> {
  const backupsOwed = options.vault.write((db) => deleteStudentRows(db, backupsToo), CHANGED_TABLES);
  dating.rowsWent();
  await removeLeftovers(options, dating, { replace: backupsToo, backupsOwed });
}

interface Leftovers {
  /** Makes a new backup and deletes the earlier ones. */
  replace: boolean;
  /** Says that the earlier backups are to go, whether now or not. */
  backupsOwed: boolean;
  /** The note of the deletion, when this is for one that has not finished. */
  finishing?: Unfinished;
}

/** Removes every file that still holds students whose rows are gone. */
async function removeLeftovers(
  options: DeleteAllOptions,
  dating: Dating,
  { replace, backupsOwed, finishing }: Leftovers,
): Promise<void> {
  const { vault } = options;
  // All asked for, and all read, before anything is awaited, so that a lock waits behind them. The two
  // that remove save first, and remove nothing if that fails.
  const removeStrays = strayFiles(options, !!finishing);
  // Asked now, as any save from here on ends that.
  const unsaved = dating.unsaved();
  const since = finishing?.since ?? unsaved;
  const setBack = !!finishing && !!since && vault.read((db) => datedBefore(db, since));
  const setAside = problemOf(vault.removeSetAside(), SET_ASIDE_LEFT);
  const snapshots = problemOf(vault.renewSnapshots(), SNAPSHOTS_LEFT);
  // The files of the samples go only once their rows are gone from the disk too.
  const saved = await vault.flush().then(
    () => true,
    (error) => {
      logFailure('Deleted student data could not be saved', error);
      return false;
    },
  );
  const copies = await Promise.all([setAside, snapshots]);
  if (!saved) throw new PlainError(NOT_SAVED);
  const written = dating.saved();
  // The note as it was read, unless the deletion was still to be saved then.
  const moments = unsaved ? written : finishing;
  // A save dated before its rows went is a clock set back too.
  const spare = finishing && sparing(options, moments?.at, setBack || (moments?.at ?? '') < (since ?? ''));
  const samples = await problemOf(removeStrays(), SAMPLES_LEFT);
  // Last, so that the new backup holds none of it.
  const { problem, unsure = 0 } = replace
    ? await replaceBackups(options, spare)
    : { problem: backupsOwed ? BACKUPS_OWED : undefined };
  const problems = [samples, ...copies, problem].filter(Boolean);
  const doubt = unsure > 0 ? keptUnsure(unsure) : undefined;
  if (problems.length === 0 && !doubt) return setNote(vault, null);
  if (replace && !problem && !doubt) setNote(vault, 'copies');
  // Pressing again does nothing about a backup that cannot be placed.
  const next = problems.length ? 'To finish, press Finish deleting.' : undefined;
  throw new PlainError(
    ['Your student records are deleted, but not everything else.', ...problems, doubt, next].filter(Boolean).join(' '),
  );
}

const keptUnsure = (count: number) => {
  const one = count === 1;
  return `${count} ${one ? 'backup' : 'backups'} in your backup folder ${one ? 'was' : 'were'} kept, because the app cannot tell whether ${one ? 'it was' : 'they were'} made before the deletion. ${one ? 'It' : 'They'} may hold student data: delete ${one ? 'it' : 'them'} yourself if so, and then press Leave them.`;
};

const dropNote = (db: Db) => db.run('DELETE FROM app_value WHERE key = ?', [UNFINISHED]);
const writeNote = (db: Db, value: string) =>
  db.run('UPDATE app_value SET value = ? WHERE key = ?', [value, UNFINISHED]);

/** Now, or after a lock that came meanwhile at the next unlock. */
function whenUnlocked(vault: DeleteAllOptions['vault'], change: (db: Db) => void): void {
  const write = () => void vault.write(change, ['app_value']);
  if (vault.state() === 'unlocked') return write();
  // Only an unlock can come after a lock.
  vault.once('state', write);
}

/**
 * Writes what is still owed, or with null that nothing is. After a quit the note stays as it was, until
 * she finishes or leaves it.
 */
function setNote(vault: DeleteAllOptions['vault'], left: Left | null): void {
  whenUnlocked(vault, (db) => {
    if (!left) return dropNote(db);
    // The moments stay.
    const { at, since } = readNote(db) ?? {};
    writeNote(db, [left, at, since].filter(Boolean).join(' '));
  });
}

/** What to tell her if `step` fails. */
const problemOf = (step: Promise<unknown>, words: string): Promise<string | undefined> =>
  step.then(
    () => undefined,
    (error) => {
      logFailure('Student data was not all deleted', error);
      return words;
    },
  );

const sampleIds = (vault: DeleteAllOptions['vault']) =>
  new Set(vault.read((db) => db.all<{ id: string }>('SELECT id FROM sample')).map(({ id }) => id));

/**
 * The files of samples that no row knows: those there are now, and those a restore still owes. Read
 * at once, and removed by what it returns. Never one of a student who is there. With `askAgain` the rows
 * are read once more just before, as a sample may have been added: after a lock that fails, and no file
 * goes.
 */
function strayFiles({ vault, attachments, attachmentsDir }: DeleteAllOptions, askAgain: boolean): () => Promise<void> {
  const known = sampleIds(vault);
  const names = readdir(attachmentsDir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  names.catch(() => {}); // told of when the files are to be removed
  return async () => {
    const owed = (await readOwed(attachmentsDir)) ?? [];
    const ids = [
      ...(await names).flatMap((name) => SAMPLE_FILE.exec(name)?.[1] ?? []),
      // A stored name begins with the id too.
      ...owed.map(({ name }) => name.slice(0, name.indexOf('.'))),
    ];
    const rows = askAgain ? sampleIds(vault) : known;
    await attachments.remove([...new Set(ids)].filter((id) => !rows.has(id)));
    await removeFile(`${owedFile(attachmentsDir)}.tmp`);
    // With no sample at all, also a list that cannot be read.
    if (rows.size === 0) await removeFile(owedFile(attachmentsDir));
  };
}

/** Which backups are to stay, apart from the new one, and how many of those only out of doubt. */
type Spare = (made: string) => Promise<{ ids: string[]; unsure: number }>;

/**
 * Finishing removes only the backups made before the deletion. Those made since stay, and so does every
 * one that cannot be placed: all of them if the note does not say when, or the clock has been set back.
 */
function sparing({ backups, backupDir, clock }: DeleteAllOptions, at: string | undefined, setBack: boolean): Spare {
  return async (made) => {
    const listed = (await backups.list()).filter(({ id }) => id !== made);
    const deleted = Date.parse(at ?? '');
    const now = clock.now().getTime();
    const doubted =
      Number.isNaN(deleted) || setBack || now < deleted || listed.some((info) => Date.parse(info.createdAt) > now);
    const spared = listed.filter((info) => doubted || !(Date.parse(info.createdAt) < deleted));
    const unsure = spared.filter((info) => doubted || !(Date.parse(info.createdAt) > deleted));
    const unread = await unlisted(backupDir(), [made, ...listed.map(({ id }) => id)]);
    return { ids: [...spared.map(({ id }) => id), ...unread], unsure: unsure.length + unread.length };
  };
}

/** Folders of backups whose date cannot be read, such as one still on its way to this computer. */
async function unlisted(dir: string, listed: string[]): Promise<string[]> {
  const none = (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  };
  const folders = await readdir(dir, { withFileTypes: true }).catch(none);
  const unread = folders.filter((entry) => entry.isDirectory() && entry.name.startsWith('TH-backup-'));
  const held = await Promise.all(
    unread
      .filter(({ name }) => !listed.includes(name))
      .map(async ({ name }) => ((await readdir(join(dir, name)).catch(none)).length ? [name] : [])),
  );
  return held.flat();
}

/** The backups without those that are to stay: removing all leaves them, and neither lists nor counts them. */
function leaving(backups: DeleteAllOptions['backups'], spare: Spare) {
  let made = '';
  let unsure = 0;
  return {
    unsure: () => unsure,
    backups: {
      whileKeeping<T>(id: string, work: () => Promise<T>): Promise<T> {
        made = id;
        return backups.whileKeeping(id, work);
      },
      async list() {
        const { ids } = await spare(made);
        return (await backups.list()).filter(({ id }) => !ids.includes(id));
      },
      async removeAll() {
        const spared = await spare(made);
        unsure = spared.unsure;
        const remove = spared.ids.reduce<() => Promise<{ kept: number }>>(
          (work, id) => () => backups.whileKeeping(id, work),
          () => backups.removeAll(),
        );
        const { kept } = await remove();
        return { kept: kept - spared.ids.length };
      },
    },
  };
}

/** Says what did not work, if anything, and how many backups stay out of doubt. */
async function replaceBackups(
  { vault, backups, backupLimitMs = BACKUP_LIMIT_MS }: DeleteAllOptions,
  spare: Spare | undefined,
): Promise<{ problem?: string; unsure?: number }> {
  const some = spare && leaving(backups, spare);
  const backUp = async () => {
    const files = await vault.saveForCopy();
    const unsaved = files === 'saved' ? undefined : 'Your data could not be saved on this computer first.';
    const result = await backups.run('manual', unsaved);
    // The list on screen, and what it says about the last backup.
    broadcast('backup:changed', null);
    return result;
  };
  const { problem } = await renewBackups({
    backUp,
    backups: some?.backups ?? backups,
    deleteOld: true,
    limitMs: backupLimitMs,
    removed: () => broadcast('backup:changed', null),
    words: {
      noneMade: 'Your earlier backups were not deleted, because a new one could not be made first.',
      stillThere: (count) => {
        const one = count === 1;
        return `${count} earlier ${one ? 'backup is' : 'backups are'} still in the backup folder, because you renamed ${one ? 'it' : 'them'} or ${one ? 'it' : 'they'} could not be deleted. ${one ? 'It still holds' : 'They still hold'} student data, so delete ${one ? 'it' : 'them'} yourself.`;
      },
    },
  });
  return { problem, unsure: some?.unsure() };
}
