// Work samples: a row in the database, and beside it an encrypted file and thumbnail. A file is written
// before its row, and a row goes, saved, before its file.
import { randomUUID } from 'node:crypto';
import type { Sample, SamplesInvoke } from '../../../shared/contract/samples';
import { localDate } from '../../../shared/dates';
import { PlainError } from '../../plain-error';
import { newFileKey, type AttachmentPart } from '../../vault/attachments';
import type { Db } from '../../vault/db';
import type { FeatureContext } from '../context';
import { checkSampleFile, checkThumb } from './check-file';

const TITLE_MAX = 200;
const NO_STUDENT = 'That student is not there any more. Go back to Classes.';
const NOT_THEIRS = 'That assignment is not one of this student’s any more. Choose another one.';
const NOT_OPENED = 'This work sample could not be opened.';
const FILES_LEFT =
  'The work sample is off the list, but its encrypted file could not be removed yet. The app removes it by itself later.';

type Files = Pick<FeatureContext, 'vault' | 'attachments'>;

/** The newest first. `hasThumb` is always false: only the files can tell. */
export const listSamples = (db: Db, studentId: string): Sample[] =>
  db
    .all<Omit<Sample, 'hasThumb'>>(
      `SELECT id, student_id AS studentId, assignment_id AS assignmentId, title, type, day
       FROM sample WHERE student_id = ? ORDER BY day DESC, at DESC, rowid DESC`,
      [studentId],
    )
    .map((sample) => ({ ...sample, hasThumb: false }));

const hasSample = (db: Db, id: string) => !!db.get('SELECT 1 FROM sample WHERE id = ?', [id]);

function checkTitle(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) throw new PlainError('Type a title.');
  // Counted in characters, so that one emoji does not count twice.
  if ([...trimmed].length > TITLE_MAX) throw new PlainError(`Keep the title to ${TITLE_MAX} characters.`);
  return trimmed;
}

/** One of a class that the student is or was in, or one they have a score for. */
function checkAssignment(db: Db, studentId: string, assignmentId: string | null): void {
  if (assignmentId === null) return;
  const theirs = db.get(
    `SELECT 1 FROM enrolment JOIN assignment_class ON assignment_class.class_id = enrolment.class_id
       WHERE student_id = ?1 AND assignment_id = ?2
     UNION ALL SELECT 1 FROM score WHERE student_id = ?1 AND assignment_id = ?2`,
    [studentId, assignmentId],
  );
  if (!theirs) throw new PlainError(NOT_THEIRS);
}

/** To be called one at a time: until a file has its row, it can be taken for one that was left behind. */
export async function addSample(
  { vault, attachments, clock }: Files & Pick<FeatureContext, 'clock'>,
  input: SamplesInvoke['samples:add'][0],
): Promise<{ id: string }> {
  const { studentId, assignmentId, type, bytes, thumb } = input;
  const title = checkTitle(input.title);
  const checkOwner = (db: Db) => {
    if (!db.get('SELECT 1 FROM student WHERE id = ?', [studentId])) throw new PlainError(NO_STUDENT);
    checkAssignment(db, studentId, assignmentId);
  };
  await checkSampleFile(type, bytes);
  checkThumb(thumb);
  vault.read(checkOwner);

  const id = randomUUID();
  const key = newFileKey();
  try {
    await attachments.write(id, 'file', key, bytes);
    await attachments.write(id, 'thumb', key, thumb);
    vault.write((db) => {
      // Again, because the student can be deleted while the files are written.
      checkOwner(db);
      const now = clock.now();
      db.run(
        `INSERT INTO sample(id, student_id, assignment_id, title, type, bytes, day, at, key)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, studentId, assignmentId, title, type, bytes.length, localDate(now), now.toISOString(), key],
      );
    }, ['sample']);
  } catch (error) {
    await attachments.remove([id]);
    throw error;
  }
  return { id };
}

/** Does nothing for a sample that is gone: a field can still send its text just after. */
export function updateSample(db: Db, { id, title, assignmentId }: SamplesInvoke['samples:update'][0]): void {
  const now = db.get<{ studentId: string; assignmentId: string | null }>(
    'SELECT student_id AS studentId, assignment_id AS assignmentId FROM sample WHERE id = ?',
    [id],
  );
  if (!now) return;
  const checked = checkTitle(title);
  // The one it has may stay, also when the class it was given to is gone.
  if (assignmentId !== now.assignmentId) checkAssignment(db, now.studentId, assignmentId);
  db.run('UPDATE sample SET title = ?, assignment_id = ? WHERE id = ?', [checked, assignmentId, id]);
}

export async function deleteSample({ vault, attachments }: Files, id: string): Promise<void> {
  vault.write((db) => db.run('DELETE FROM sample WHERE id = ?', [id]), ['sample']);
  try {
    await vault.flush();
    await attachments.remove([id]);
  } catch (error) {
    logFailure('The files of a work sample could not be removed', error);
    throw new PlainError(FILES_LEFT);
  }
}

async function readPart({ vault, attachments }: Files, id: string, part: AttachmentPart): Promise<Buffer | null> {
  const row = vault.read((db) => db.get<{ key: Uint8Array }>('SELECT key FROM sample WHERE id = ?', [id]));
  return row ? attachments.read(id, part, row.key) : null;
}

/** The decrypted file, which may never be written to the disk except in an export she asked for. */
export async function readSampleBytes(ctx: Files, id: string): Promise<Buffer> {
  const bytes = await readPart(ctx, id, 'file').catch((error) => {
    if (isLocked(error)) throw error;
    logFailure('A work sample could not be opened', error);
    return null;
  });
  if (!bytes) throw new PlainError(NOT_OPENED);
  return bytes;
}

/** Null if there is none that can be used. The window then makes a new one. */
export const readThumb = (ctx: Files, id: string): Promise<Buffer | null> =>
  readPart(ctx, id, 'thumb').catch((error) => {
    if (isLocked(error)) throw error;
    logFailure('A thumbnail could not be read', error);
    return null;
  });

export async function setThumb({ vault, attachments }: Files, id: string, thumb: Uint8Array): Promise<void> {
  checkThumb(thumb);
  const row = vault.read((db) => db.get<{ key: Uint8Array }>('SELECT key FROM sample WHERE id = ?', [id]));
  if (!row) throw new PlainError(NOT_OPENED);
  await attachments.write(id, 'thumb', row.key, thumb);
  // The sample can be deleted, with its files, while this one waits for its turn.
  if (!vault.read((db) => hasSample(db, id))) await attachments.remove([id]);
}

export const isLocked = (error: unknown): boolean => (error as Error).name === 'VaultLockedError';

/** By its code only: the message can hold a path. */
export function logFailure(what: string, error: unknown): void {
  const { code, name } = error as NodeJS.ErrnoException;
  console.error(what, code ?? name);
}
