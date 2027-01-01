// What was asked of Claude and what came back. The only place with SQL for its three tables.
// A function that writes must run inside a transaction, as `vault.write` does.
import { randomInt, randomUUID } from 'node:crypto';
import type { Ask, BatchInfo, Draft, DraftInfo, HandoffView, JobInfo } from '../../../shared/contract/handoff';
import { isDeepStrictEqual } from 'node:util';
import { localDate } from '../../../shared/dates';
import type { HandoffJob } from '../../handoff/formats';
import type { JobTypeName } from '../../handoff/job-types';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';

/** As many as a request can hold. */
const MAX_JOBS = 50;

/** An attachment: a file of hers, and its final name in the batch. */
export interface JobFile {
  name: string;
  materialId: string;
}

/** What a job is made of. `ask` is the form as she filled it in, and `job` is what Claude gets. */
export interface NewJob {
  ask: Ask;
  job: HandoffJob;
  files: JobFile[];
}

export interface StoredJob extends NewJob {
  id: string;
  batchId: string | null;
  type: JobTypeName;
  title: string;
  /** Null also once the unit is deleted. */
  unitId: string | null;
  /** `closed` when she asked again or gave up on it. */
  state: 'outbox' | 'sent' | 'answered' | 'failed' | 'closed';
  reason: string;
}

interface JobRow {
  id: string;
  batch_id: string | null;
  type: JobTypeName;
  title: string;
  unit_id: string | null;
  unit_name: string | null;
  ask: string;
  job: string;
  files: string;
  state: StoredJob['state'];
  reason: string;
  created_at: string;
  sent_at: string | null;
}

interface DraftRow {
  id: string;
  job_id: string;
  type: JobTypeName;
  unit_id: string | null;
  unit_name: string | null;
  title: string;
  received: string;
  content: string;
  note: string;
  left_out: string;
  state: Draft['state'];
  received_at: string;
  became_id: string | null;
}

const SELECT_JOBS = `SELECT job.*, unit.name AS unit_name, batch.sent_at
  FROM handoff_job AS job LEFT JOIN unit ON unit.id = job.unit_id LEFT JOIN handoff_batch AS batch ON batch.id = job.batch_id`;
const SELECT_DRAFTS = `SELECT draft.*, unit.name AS unit_name
  FROM claude_draft AS draft LEFT JOIN unit ON unit.id = draft.unit_id`;

// Jobs.

/** A job needs its id before it can be built. */
export const newJobId = (): string => randomUUID();

/** Puts a job in the outbox, and gives its id. */
export function addJob(db: Db, { ask, job, files }: NewJob, now: Date): string {
  assertUnit(db, ask.unitId);
  db.run(
    `INSERT INTO handoff_job(id, type, title, unit_id, ask, job, files, state, created_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, 'outbox', ?)`,
    [job.id, ask.type, job.title, ask.unitId, JSON.stringify(ask), JSON.stringify(job), JSON.stringify(files), now.toISOString()],
  );
  return job.id;
}

/** Only while it is in the outbox. The new job keeps the id. */
export function changeJob(db: Db, id: string, { ask, job, files }: NewJob): void {
  if (findJob(db, id).state !== 'outbox') throw new PlainError('This request was sent already, so it cannot be changed.');
  if (job.id !== id) throw new Error('A job keeps its id');
  assertUnit(db, ask.unitId);
  db.run("UPDATE handoff_job SET type = ?, title = ?, unit_id = ?, ask = ?, job = ?, files = ?, reason = '' WHERE id = ?", [
    ask.type,
    job.title,
    ask.unitId,
    JSON.stringify(ask),
    JSON.stringify(job),
    JSON.stringify(files),
    id,
  ]);
}

/** Deletes it from the outbox. One that was sent is closed: an answer may still come. */
export function removeJob(db: Db, id: string, now: Date): void {
  const { state } = findJob(db, id);
  if (state === 'answered') throw new PlainError('Claude has answered this request already.');
  if (state === 'outbox') db.run('DELETE FROM handoff_job WHERE id = ?', [id]);
  else markJob(db, id, 'closed', now);
}

/** Says at a job in the outbox why it could not be sent. Changes nothing for any other. */
export const holdJob = (db: Db, id: string, reason: string): void =>
  db.run("UPDATE handoff_job SET reason = ? WHERE id = ? AND state = 'outbox'", [reason, id]);

/**
 * For a job that was sent. `reason` says why it failed. Changes nothing and gives false for one in the
 * outbox, and for a failure of one that has an answer or that she has given up on.
 */
export function markJob(db: Db, id: string, state: 'answered' | 'failed' | 'closed', now: Date, reason = ''): boolean {
  const { state: before } = findJob(db, id);
  if (before === 'outbox' || (state === 'failed' && before !== 'sent' && before !== 'failed')) return false;
  db.run('UPDATE handoff_job SET state = ?, reason = ?, closed_at = CASE WHEN ? THEN coalesce(closed_at, ?) END WHERE id = ?', [
    state,
    reason,
    state === 'closed' ? 1 : 0,
    now.toISOString(),
    id,
  ]);
  return true;
}

export function getJob(db: Db, id: string): StoredJob {
  const row = findJob(db, id);
  return {
    id: row.id,
    batchId: row.batch_id,
    type: row.type,
    title: row.title,
    unitId: row.unit_id,
    // The form must not offer a unit that is deleted.
    ask: { ...(JSON.parse(row.ask) as Ask), unitId: row.unit_id },
    job: JSON.parse(row.job) as HandoffJob,
    files: JSON.parse(row.files) as JobFile[],
    state: row.state,
    reason: row.reason,
  };
}

/** What has no answer yet, in the order it was asked. */
export function handoffLists(db: Db): Pick<HandoffView, 'outbox' | 'sent' | 'failed'> {
  const jobs = db
    .all<JobRow>(`${SELECT_JOBS} WHERE job.state IN ('outbox', 'sent', 'failed') ORDER BY job.created_at, job.rowid`)
    .map((row) => ({ batchId: row.batch_id, info: jobInfo(row) }));
  const inState = (state: JobInfo['state']) => jobs.filter(({ info }) => info.state === state);
  const sent = db
    .all<{ id: string; sent_at: string; answered: number }>(
      // An answer that she brought in by hand leaves no read_sha.
      `SELECT id, sent_at, read_sha IS NOT NULL OR EXISTS(SELECT 1 FROM handoff_job
         WHERE batch_id = batch.id AND state IN ('answered', 'failed')) AS answered
       FROM handoff_batch AS batch ORDER BY sent_at, rowid`,
    )
    .map(
      (batch): BatchInfo => ({
        id: batch.id,
        sentAt: batch.sent_at,
        jobs: inState('sent').filter(({ batchId }) => batchId === batch.id).map(({ info }) => info),
        partlyAnswered: batch.answered === 1,
      }),
    )
    .filter((batch) => batch.jobs.length > 0);
  return { outbox: inState('outbox').map(({ info }) => info), sent, failed: inState('failed').map(({ info }) => info) };
}

const jobInfo = (row: JobRow): JobInfo => ({
  id: row.id,
  type: row.type,
  title: row.title,
  unitName: row.unit_name,
  createdAt: row.created_at,
  sentAt: row.sent_at,
  state: row.state as JobInfo['state'],
  reason: row.reason,
});

function findJob(db: Db, id: string): JobRow {
  const row = db.get<JobRow>(`${SELECT_JOBS} WHERE job.id = ?`, [id]);
  if (!row) throw new PlainError('That request is no longer there.');
  return row;
}

// Batches.

export interface StoredBatch {
  id: string;
  /** The hand-off folder it was sent to. She may have chosen another one since. */
  dir: string;
  /** When it was in the hand-off folder, or null if that is not known to have worked. */
  writtenAt: string | null;
  /** The SHA-256 of the last result that was taken in. */
  readSha: string | null;
  clearedAt: string | null;
  /** A job in it still waits for an answer. */
  waiting: boolean;
  /** Each job is closed, or answered with no draft waiting for her. */
  finished: boolean;
}

/** Marks these jobs as sent together to this hand-off folder, and gives the id of their batch. */
export function makeBatch(db: Db, jobIds: string[], dir: string, now: Date): string {
  const ids = [...new Set(jobIds)];
  if (ids.length === 0) throw new PlainError('There is nothing to send.');
  if (ids.length > MAX_JOBS) throw new PlainError(`Send at most ${MAX_JOBS} requests at a time.`);
  if (ids.some((id) => findJob(db, id).state !== 'outbox')) throw new PlainError('This request was sent already.');
  const batchId = newBatchId(now);
  db.run('INSERT INTO handoff_batch(id, dir, sent_at) VALUES(?, ?, ?)', [batchId, dir, now.toISOString()]);
  for (const id of ids) {
    db.run("UPDATE handoff_job SET batch_id = ?, state = 'sent', reason = '' WHERE id = ?", [batchId, id]);
  }
  return batchId;
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Such as 2027-01-06-k3f9x2ab. It cannot be guessed, so a result that names it answers this app. */
const newBatchId = (now: Date): string =>
  `${localDate(now)}-${Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;

/** The jobs as Claude got them, in the order they were asked. Null if this app has no such batch. */
export function batchJobs(db: Db, batchId: string): HandoffJob[] | null {
  if (!db.get('SELECT 1 FROM handoff_batch WHERE id = ?', [batchId])) return null;
  return db
    .all<{ job: string }>('SELECT job FROM handoff_job WHERE batch_id = ? ORDER BY created_at, rowid', [batchId])
    .map(({ job }) => JSON.parse(job) as HandoffJob);
}

/** The names of all files that went with a batch. */
export const batchFiles = (db: Db, batchId: string): string[] =>
  db
    .all<{ files: string }>('SELECT files FROM handoff_job WHERE batch_id = ?', [batchId])
    .flatMap(({ files }) => (JSON.parse(files) as JobFile[]).map(({ name }) => name));

/** The jobs of `batch` that keep it from being finished. */
const OPEN_JOBS = `SELECT 1 FROM handoff_job AS job WHERE job.batch_id = batch.id AND (job.state IN ('sent', 'failed')
  OR EXISTS(SELECT 1 FROM claude_draft WHERE job_id = job.id AND state = 'waiting'))`;

/** All that are kept, the oldest first. */
export function listBatches(db: Db): StoredBatch[] {
  return db
    .all<{ id: string; dir: string; written_at: string | null; read_sha: string | null; cleared_at: string | null; waiting: number; open: number }>(
      `SELECT batch.*,
         EXISTS(SELECT 1 FROM handoff_job WHERE batch_id = batch.id AND state = 'sent') AS waiting,
         EXISTS(${OPEN_JOBS}) AS open
       FROM handoff_batch AS batch ORDER BY sent_at, rowid`,
    )
    .map((row) => ({
      id: row.id,
      dir: row.dir,
      writtenAt: row.written_at,
      readSha: row.read_sha,
      clearedAt: row.cleared_at,
      waiting: row.waiting === 1,
      finished: row.open === 0,
    }));
}

/** For a hand-off folder that she moved with the batch in it. */
export const moveBatch = (db: Db, batchId: string, dir: string): void =>
  db.run('UPDATE handoff_batch SET dir = ? WHERE id = ?', [dir, batchId]);

export const markWritten = (db: Db, batchId: string, now: Date): void =>
  db.run('UPDATE handoff_batch SET written_at = ? WHERE id = ?', [now.toISOString(), batchId]);

/** A result proves that the batch was written. A new one is in the folder, so that has to be cleared again. */
export const markRead = (db: Db, batchId: string, sha: string, now: Date): void =>
  db.run(
    `UPDATE handoff_batch SET read_sha = ?1, written_at = coalesce(written_at, ?2),
       cleared_at = CASE WHEN read_sha = ?1 THEN cleared_at END WHERE id = ?3`,
    [sha, now.toISOString(), batchId],
  );

export const markCleared = (db: Db, batchId: string, now: Date): void =>
  db.run('UPDATE handoff_batch SET cleared_at = ? WHERE id = ?', [now.toISOString(), batchId]);

/**
 * Puts the jobs of a batch that did not reach the folder back in the outbox, with the reason in words.
 * Changes nothing and gives false if the batch was written, or if any answer shows that Claude has had it.
 */
export function putBack(db: Db, batchId: string, reason: string): boolean {
  const unsent = db.get(
    `SELECT 1 FROM handoff_batch AS batch WHERE id = ? AND written_at IS NULL AND read_sha IS NULL
       AND NOT EXISTS(SELECT 1 FROM handoff_job AS job WHERE job.batch_id = batch.id AND (job.state IN ('answered', 'failed')
         OR EXISTS(SELECT 1 FROM claude_draft WHERE job_id = job.id)))`,
    [batchId],
  );
  if (!unsent) return false;
  // Claude never got these, and she has given up on them.
  db.run("DELETE FROM handoff_job WHERE batch_id = ? AND state = 'closed'", [batchId]);
  db.run("UPDATE handoff_job SET batch_id = NULL, state = 'outbox', reason = ? WHERE batch_id = ?", [reason, batchId]);
  db.run('DELETE FROM handoff_batch WHERE id = ?', [batchId]);
  return true;
}

/**
 * The finished batches whose last job was decided or closed before this. One that is not cleared from the
 * folder is not among them, because clearing needs what is kept here.
 */
export function oldBatches(db: Db, before: Date): string[] {
  const old = db.all<{ id: string }>(
    `SELECT batch.id FROM handoff_batch AS batch
      WHERE batch.cleared_at IS NOT NULL AND NOT EXISTS(${OPEN_JOBS})
        AND max(batch.sent_at,
          coalesce((SELECT max(closed_at) FROM handoff_job WHERE batch_id = batch.id), ''),
          coalesce((SELECT max(draft.decided_at) FROM claude_draft AS draft JOIN handoff_job AS job ON job.id = draft.job_id
                     WHERE job.batch_id = batch.id), '')) < ?`,
    [before.toISOString()],
  );
  return old.map(({ id }) => id);
}

/** Deletes the `oldBatches`, with their jobs and drafts. */
export function deleteOldBatches(db: Db, before: Date): void {
  for (const id of oldBatches(db, before)) {
    db.run('DELETE FROM claude_draft WHERE job_id IN (SELECT id FROM handoff_job WHERE batch_id = ?)', [id]);
    db.run('DELETE FROM handoff_job WHERE batch_id = ?', [id]);
    db.run('DELETE FROM handoff_batch WHERE id = ?', [id]);
  }
}

// Drafts.

/**
 * Adds what came for a job, as a new draft that waits for her, and gives its id. `replaces` is a waiting
 * draft of the same job that it takes the place of, in the unit that one is in.
 */
export function addDraft(
  db: Db,
  { jobId, content, note, replaces }: { jobId: string; content: unknown; note: string; replaces?: string },
  now: Date,
): string {
  const job = findJob(db, jobId);
  const old = replaces === undefined ? null : findWaiting(db, replaces);
  if (old) {
    if (old.job_id !== jobId) throw new Error('A draft replaces only one of the same job');
    db.run("UPDATE claude_draft SET state = 'replaced', decided_at = ? WHERE id = ?", [now.toISOString(), old.id]);
  }
  const id = randomUUID();
  const received = JSON.stringify(content);
  db.run(
    `INSERT INTO claude_draft(id, job_id, type, unit_id, title, received, content, note, state, received_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?)`,
    [id, jobId, job.type, (old ?? job).unit_id, titleOf(content) ?? job.title, received, received, note, now.toISOString()],
  );
  return id;
}

/** The newest first. Those that were replaced are not among them. */
export function listDrafts(db: Db): DraftInfo[] {
  return db
    .all<DraftRow>(`${SELECT_DRAFTS} WHERE draft.state <> 'replaced' ORDER BY draft.received_at DESC, draft.rowid DESC`)
    .map(draftInfo);
}

export const waitingDrafts = (db: Db): number =>
  db.get<{ n: number }>("SELECT count(*) AS n FROM claude_draft WHERE state = 'waiting'")!.n;

/** All but `lookAt`, which is worked out from the content and from `jobOfDraft`. */
export function getDraft(db: Db, id: string): Omit<Draft, 'lookAt'> {
  const row = findDraft(db, id);
  return {
    ...draftInfo(row),
    state: row.state,
    newerId: row.state === 'replaced' ? newestOther(db, row) : null,
    unitId: row.unit_id,
    content: JSON.parse(row.content),
    input: jobOfDraft(db, id).input,
    leftOut: JSON.parse(row.left_out) as string[],
    note: row.note,
    edited: isEdited(row),
    becameId: row.became_id,
  };
}

// By the order they came in, because the clock may have been set back.
const newestOther = (db: Db, { id, job_id }: DraftRow): string | null =>
  db.get<{ id: string }>(
    'SELECT id FROM claude_draft WHERE job_id = ? AND id <> ? ORDER BY rowid DESC LIMIT 1',
    [job_id, id],
  )?.id ?? null;

/** The job that a draft answers, as Claude got it. */
export function jobOfDraft(db: Db, draftId: string): HandoffJob {
  const row = db.get<{ job: string }>(
    'SELECT job.job FROM claude_draft AS draft JOIN handoff_job AS job ON job.id = draft.job_id WHERE draft.id = ?',
    [draftId],
  );
  if (!row) throw new PlainError(DRAFT_GONE);
  return JSON.parse(row.job) as HandoffJob;
}

const rowsOfJob = (db: Db, jobId: string): DraftRow[] =>
  db.all<DraftRow>(`${SELECT_DRAFTS} WHERE draft.job_id = ? ORDER BY draft.rowid`, [jobId]);

/** Every draft of a job, also replaced ones, the oldest first. */
export const draftsOfJob = (db: Db, jobId: string): { id: string; state: Draft['state']; edited: boolean }[] =>
  rowsOfJob(db, jobId).map((row) => ({ id: row.id, state: row.state, edited: isEdited(row) }));

/** True if this is what came for the job before, whatever she has done with that draft. */
export function hasReceived(db: Db, jobId: string, content: unknown): boolean {
  const text = JSON.stringify(content);
  return rowsOfJob(db, jobId).some((row) => sameJson(row.received, text));
}

/** Keeps her edits, also if they do not fit the schema yet. Without a title, the last one stays on the list. */
export function saveDraft(db: Db, id: string, { content, leftOut }: Pick<Draft, 'content' | 'leftOut'>): void {
  const { title } = findWaiting(db, id);
  db.run('UPDATE claude_draft SET title = ?, content = ?, left_out = ? WHERE id = ?', [
    titleOf(content) ?? title,
    JSON.stringify(content),
    JSON.stringify(leftOut),
    id,
  ]);
}

export function setDraftUnit(db: Db, id: string, unitId: string | null): void {
  findWaiting(db, id);
  assertUnit(db, unitId);
  db.run('UPDATE claude_draft SET unit_id = ? WHERE id = ?', [unitId, id]);
}

export function decideDraft(
  db: Db,
  id: string,
  decision: { state: 'approved'; becameId: string } | { state: 'discarded' },
  now: Date,
): void {
  findWaiting(db, id);
  db.run('UPDATE claude_draft SET state = ?, decided_at = ?, became_id = ? WHERE id = ?', [
    decision.state,
    now.toISOString(),
    decision.state === 'approved' ? decision.becameId : null,
    id,
  ]);
}

/** Only one that was discarded. */
export function bringBackDraft(db: Db, id: string): void {
  if (findNewest(db, id).state !== 'discarded') throw new PlainError('This draft was not discarded.');
  db.run("UPDATE claude_draft SET state = 'waiting', decided_at = NULL WHERE id = ?", [id]);
}

/** For a list, which has none that were replaced. */
const draftInfo = (row: DraftRow): DraftInfo => ({
  id: row.id,
  type: row.type,
  title: row.title,
  unitName: row.unit_name,
  receivedAt: row.received_at,
  state: row.state as DraftInfo['state'],
});

const isEdited = (row: DraftRow): boolean => !sameJson(row.content, row.received) || row.left_out !== '[]';

/** Whatever the order of the keys. Both are text made by JSON.stringify, which writes -0 as 0. */
const sameJson = (a: string, b: string): boolean => a === b || isDeepStrictEqual(JSON.parse(a), JSON.parse(b));

const DRAFT_GONE = 'That draft is no longer there.';

function findDraft(db: Db, id: string): DraftRow {
  const row = db.get<DraftRow>(`${SELECT_DRAFTS} WHERE draft.id = ?`, [id]);
  if (!row) throw new PlainError(DRAFT_GONE);
  return row;
}

/** Refuses one that was replaced, so that she never decides about something other than what she was reading. */
function findNewest(db: Db, id: string): DraftRow {
  const row = findDraft(db, id);
  if (row.state === 'replaced') throw new PlainError('Claude has sent a newer version of this draft.');
  return row;
}

/** Throws a PlainError that says why if she can no longer decide about it. */
export const assertWaiting = (db: Db, id: string): void => void findWaiting(db, id);

function findWaiting(db: Db, id: string): DraftRow {
  const row = findNewest(db, id);
  if (row.state === 'approved') throw new PlainError('You have approved this draft already.');
  if (row.state === 'discarded') throw new PlainError('You have discarded this draft. Bring it back first.');
  return row;
}

/** Every kind of draft has a title. Null if she has emptied it. */
function titleOf(content: unknown): string | null {
  const title = (content as { title?: unknown } | null)?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : null;
}

function assertUnit(db: Db, unitId: string | null): void {
  if (unitId !== null && !db.get('SELECT 1 FROM unit WHERE id = ?', [unitId])) {
    throw new PlainError('That unit is no longer there. Choose another one.');
  }
}
