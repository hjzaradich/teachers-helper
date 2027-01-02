// Deleting all student data: the rows first, saved, and then every file in the app's own folder that
// still holds them, and with them the old backups if she asks.
import { readdir } from 'node:fs/promises';
import type { PeopleInvoke } from '../../../shared/contract/people';
import { broadcast } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import { removeFile } from '../../vault/atomic-write';
import { owedFile, readOwed } from '../../vault/attachments';
import { BACKUP_LIMIT_MS, type Backups } from '../../vault/backup';
import type { Db } from '../../vault/db';
import { renewBackups } from '../../vault/renew-backups';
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

/**
 * Takes out every student and all that hangs on them, which the database does, and what is typed and
 * not saved. Says whether old backups are to go, now or from a time before. To be called inside a
 * transaction.
 */
function deleteStudentRows(db: Db, backupsToo: boolean): boolean {
  db.run('DELETE FROM student');
  db.run('UPDATE assignment_class SET final_at = NULL');
  // A draft can name a student without referring to them. Only those of labs and rubrics are known not to.
  db.run("DELETE FROM draft WHERE instr(key, 'lab:') <> 1 AND instr(key, 'rubric:') <> 1");
  const before = db.get<{ value: string }>('SELECT value FROM app_value WHERE key = ?', [UNFINISHED]);
  const backupsOwed = backupsToo || before?.value === 'backups';
  db.run('INSERT INTO app_value(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
    UNFINISHED, backupsOwed ? 'backups' : 'copies',
  ]);
  return backupsOwed;
}

interface DeleteAllOptions {
  vault: Pick<
    Vault,
    'verifyPasscode' | 'read' | 'write' | 'flush' | 'removeSetAside' | 'renewSnapshots' | 'saveForCopy' | 'state' | 'once'
  >;
  attachments: AttachmentStore;
  attachmentsDir: string;
  backups: Pick<Backups, 'run' | 'list' | 'removeAll' | 'whileKeeping'>;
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

  const kept = () =>
    options.vault.read((db) => db.get<{ value: Left }>('SELECT value FROM app_value WHERE key = ?', [UNFINISHED]))
      ?.value ?? null;

  /** What an earlier deletion still owes. Nothing while one is running, which may yet finish it. */
  const left = (): PeopleInvoke['students:deletionLeft'][1] => {
    const owed = kept();
    return { left: running ? null : owed };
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

  const remove = ({ passcode, backupsToo }: Request) => withPasscode(passcode, () => deleteAll(options, backupsToo));

  /** Removes only what a deletion left behind, and never a row: she may have added students since. */
  const finish = ({ passcode }: PeopleInvoke['students:finishDeletion'][0]) =>
    withPasscode(passcode, async () => {
      const owed = kept();
      if (owed) await removeLeftovers(options, { replace: owed === 'backups', backupsOwed: owed === 'backups' });
    });

  /** Takes the note away, and leaves what was not removed where it is. */
  const leave = (): void => {
    if (running) throw new PlainError(BUSY);
    options.vault.write(dropNote, ['app_value']);
    tellLeft();
  };

  return { remove, finish, leave, left };
}

async function deleteAll(options: DeleteAllOptions, backupsToo: boolean): Promise<void> {
  const backupsOwed = options.vault.write((db) => deleteStudentRows(db, backupsToo), CHANGED_TABLES);
  await removeLeftovers(options, { replace: backupsToo, backupsOwed });
}

/**
 * Removes every file that still holds students whose rows are gone. `replace` makes a new backup and
 * deletes the earlier ones, and `backupsOwed` says that these are to go, whether now or not.
 */
async function removeLeftovers(
  options: DeleteAllOptions,
  { replace, backupsOwed }: { replace: boolean; backupsOwed: boolean },
): Promise<void> {
  const { vault } = options;
  // All asked for, and all read, before anything is awaited, so that a lock waits behind them. The two
  // that remove save first, and remove nothing if that fails.
  const removeStrays = strayFiles(options);
  const setAside = problemOf(vault.removeSetAside(), SET_ASIDE_LEFT);
  const snapshots = problemOf(vault.renewSnapshots(), SNAPSHOTS_LEFT);
  // The files of the samples go only once their rows are gone from the disk too.
  const saved = await vault.flush().then(
    () => true,
    (error) => {
      console.error('Deleted student data could not be saved', codeOf(error));
      return false;
    },
  );
  const copies = await Promise.all([setAside, snapshots]);
  if (!saved) throw new PlainError(NOT_SAVED);
  const samples = await problemOf(removeStrays(), SAMPLES_LEFT);
  // Last, so that the new backup holds none of it.
  const backups = replace ? await replaceBackups(options) : backupsOwed ? BACKUPS_OWED : undefined;
  const problems = [samples, ...copies, backups].filter(Boolean);
  if (problems.length === 0) return setNote(vault, null);
  if (replace && !backups) setNote(vault, 'copies');
  throw new PlainError(
    `Your student records are deleted, but not everything else. ${problems.join(' ')} To finish, press Finish deleting.`,
  );
}

const dropNote = (db: Db) => db.run('DELETE FROM app_value WHERE key = ?', [UNFINISHED]);

/**
 * Writes what is still owed, or with null that nothing is. After a lock that came meanwhile, at the next
 * unlock. After a quit the note stays as it was, until she finishes or leaves it.
 */
function setNote(vault: DeleteAllOptions['vault'], left: Left | null): void {
  const write = () =>
    void vault.write(
      (db) => (left ? db.run('UPDATE app_value SET value = ? WHERE key = ?', [left, UNFINISHED]) : dropNote(db)),
      ['app_value'],
    );
  if (vault.state() === 'unlocked') return write();
  // Only an unlock can come after a lock.
  vault.once('state', write);
}

/** All that is logged of an error: its message can hold a path, and with it a name. */
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code ?? (error as Error).name;

/** What to tell her if `step` fails. */
const problemOf = (step: Promise<unknown>, words: string): Promise<string | undefined> =>
  step.then(
    () => undefined,
    (error) => {
      console.error('Student data was not all deleted', codeOf(error));
      return words;
    },
  );

/**
 * The files of samples that no row knows: those there are now, and those a restore still owes. Read
 * at once, and removed by what it returns. Never one of a student who is there.
 */
function strayFiles({ vault, attachments, attachmentsDir }: DeleteAllOptions): () => Promise<void> {
  const known = new Set(vault.read((db) => db.all<{ id: string }>('SELECT id FROM sample')).map(({ id }) => id));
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
    await attachments.remove([...new Set(ids)].filter((id) => !known.has(id)));
    await removeFile(`${owedFile(attachmentsDir)}.tmp`);
    // With no sample at all, also a list that cannot be read.
    if (known.size === 0) await removeFile(owedFile(attachmentsDir));
  };
}

/** Returns what did not work, if anything. */
async function replaceBackups({
  vault,
  backups,
  backupLimitMs = BACKUP_LIMIT_MS,
}: DeleteAllOptions): Promise<string | undefined> {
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
    backups,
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
  return problem;
}
