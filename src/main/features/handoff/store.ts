// What was asked of Claude and what came back. The only place with SQL for its three tables.
// A function that writes must run inside a transaction, as `vault.write` does.
import { randomInt, randomUUID } from 'node:crypto';
import type { Ask, BatchInfo, Draft, DraftInfo, HandoffView, JobInfo } from '../../../shared/contract/handoff';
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
  type: JobTypeName;
  unit_id: string | null;
  unit_name: string | null;
  title: string;
  received: string;
  content: string;
  note: string;
  left_out: string;
  state: DraftInfo['state'] | 'replaced';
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
  db.run('UPDATE handoff_job SET type = ?, title = ?, unit_id = ?, ask = ?, job = ?, files = ? WHERE id = ?', [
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
export function removeJob(db: Db, id: string): void {
  const { state } = findJob(db, id);
  if (state === 'answered') throw new PlainError('Claude has answered this request already.');
  if (state === 'outbox') db.run('DELETE FROM handoff_job WHERE id = ?', [id]);
  else markJob(db, id, 'closed');
}

/** For a job that was sent. `reason` says why it failed. */
export function markJob(db: Db, id: string, state: 'answered' | 'failed' | 'closed', reason = ''): void {
  if (findJob(db, id).state === 'outbox') throw new Error('This job was never sent');
  db.run('UPDATE handoff_job SET state = ?, reason = ? WHERE id = ?', [state, reason, id]);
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
    .all<{ id: string; sent_at: string; read_sha: string | null }>('SELECT * FROM handoff_batch ORDER BY sent_at, rowid')
    .map(
      (batch): BatchInfo => ({
        id: batch.id,
        sentAt: batch.sent_at,
        jobs: inState('sent').filter(({ batchId }) => batchId === batch.id).map(({ info }) => info),
        partlyAnswered: batch.read_sha !== null,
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

/** Marks these jobs as sent together, and gives the id of their batch. */
export function makeBatch(db: Db, jobIds: string[], now: Date): string {
  const ids = [...new Set(jobIds)];
  if (ids.length === 0) throw new PlainError('There is nothing to send.');
  if (ids.length > MAX_JOBS) throw new PlainError(`Send at most ${MAX_JOBS} requests at a time.`);
  if (ids.some((id) => findJob(db, id).state !== 'outbox')) throw new PlainError('This request was sent already.');
  const batchId = newBatchId(now);
  db.run('INSERT INTO handoff_batch(id, sent_at) VALUES(?, ?)', [batchId, now.toISOString()]);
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

/** The jobs of `batch` that keep it from being finished. */
const OPEN_JOBS = `SELECT 1 FROM handoff_job AS job WHERE job.batch_id = batch.id AND (job.state IN ('sent', 'failed')
  OR EXISTS(SELECT 1 FROM claude_draft WHERE job_id = job.id AND state = 'waiting'))`;

/** All that are kept, the oldest first. */
export function listBatches(db: Db): StoredBatch[] {
  return db
    .all<{ id: string; written_at: string | null; read_sha: string | null; cleared_at: string | null; waiting: number; open: number }>(
      `SELECT batch.*,
         EXISTS(SELECT 1 FROM handoff_job WHERE batch_id = batch.id AND state = 'sent') AS waiting,
         EXISTS(${OPEN_JOBS}) AS open
       FROM handoff_batch AS batch ORDER BY sent_at, rowid`,
    )
    .map((row) => ({
      id: row.id,
      writtenAt: row.written_at,
      readSha: row.read_sha,
      clearedAt: row.cleared_at,
      waiting: row.waiting === 1,
      finished: row.open === 0,
    }));
}

export const markWritten = (db: Db, batchId: string, now: Date): void =>
  db.run('UPDATE handoff_batch SET written_at = ? WHERE id = ?', [now.toISOString(), batchId]);

export const markRead = (db: Db, batchId: string, sha: string): void =>
  db.run('UPDATE handoff_batch SET read_sha = ? WHERE id = ?', [sha, batchId]);

export const markCleared = (db: Db, batchId: string, now: Date): void =>
  db.run('UPDATE handoff_batch SET cleared_at = ? WHERE id = ?', [now.toISOString(), batchId]);

/** Puts the jobs of a batch that did not reach the folder back in the outbox, with the reason in words. */
export function putBack(db: Db, batchId: string, reason: string): void {
  if (db.get('SELECT 1 FROM handoff_batch WHERE id = ? AND written_at IS NOT NULL', [batchId])) {
    throw new Error('This batch is in the folder, so Claude may be at work on it');
  }
  // Claude never got these, and she has given up on them.
  db.run("DELETE FROM handoff_job WHERE batch_id = ? AND state = 'closed'", [batchId]);
  db.run("UPDATE handoff_job SET batch_id = NULL, state = 'outbox', reason = ? WHERE batch_id = ?", [reason, batchId]);
  db.run('DELETE FROM handoff_batch WHERE id = ?', [batchId]);
}

/** Deletes each finished batch whose last draft was decided before this, with its jobs and drafts. */
export function deleteOldBatches(db: Db, before: Date): void {
  const old = db.all<{ id: string }>(
    `SELECT batch.id FROM handoff_batch AS batch
      WHERE NOT EXISTS(${OPEN_JOBS})
        AND coalesce((SELECT max(draft.decided_at) FROM claude_draft AS draft JOIN handoff_job AS job ON job.id = draft.job_id
                       WHERE job.batch_id = batch.id), batch.sent_at) < ?`,
    [before.toISOString()],
  );
  for (const { id } of old) {
    db.run('DELETE FROM claude_draft WHERE job_id IN (SELECT id FROM handoff_job WHERE batch_id = ?)', [id]);
    db.run('DELETE FROM handoff_job WHERE batch_id = ?', [id]);
    db.run('DELETE FROM handoff_batch WHERE id = ?', [id]);
  }
}

// Drafts.

/** Adds what came for a job, as a new draft that waits for her, and gives its id. */
export function addDraft(
  db: Db,
  { jobId, content, note }: { jobId: string; content: unknown; note: string },
  now: Date,
): string {
  const job = findJob(db, jobId);
  const id = randomUUID();
  const received = JSON.stringify(content);
  db.run(
    `INSERT INTO claude_draft(id, job_id, type, unit_id, title, received, content, note, state, received_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?)`,
    [id, jobId, job.type, job.unit_id, titleOf(content) ?? job.title, received, received, note, now.toISOString()],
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
    unitId: row.unit_id,
    content: JSON.parse(row.content),
    leftOut: JSON.parse(row.left_out) as string[],
    note: row.note,
    edited: isEdited(row),
    becameId: row.became_id,
  };
}

/** The job that a draft answers, as Claude got it. */
export function jobOfDraft(db: Db, draftId: string): HandoffJob {
  const row = db.get<{ job: string }>(
    'SELECT job.job FROM claude_draft AS draft JOIN handoff_job AS job ON job.id = draft.job_id WHERE draft.id = ?',
    [draftId],
  );
  if (!row) throw new PlainError(DRAFT_GONE);
  return JSON.parse(row.job) as HandoffJob;
}

/** Every draft of a job, also replaced ones, the oldest first. `received` is what came, without her edits. */
export function draftsOfJob(
  db: Db,
  jobId: string,
): { id: string; state: DraftRow['state']; received: unknown; edited: boolean }[] {
  return db
    .all<DraftRow>(`${SELECT_DRAFTS} WHERE draft.job_id = ? ORDER BY draft.received_at, draft.rowid`, [jobId])
    .map((row) => ({ id: row.id, state: row.state, received: JSON.parse(row.received), edited: isEdited(row) }));
}

/** For one that a newer answer takes the place of. */
export function replaceDraft(db: Db, id: string, now: Date): void {
  findWaiting(db, id);
  db.run("UPDATE claude_draft SET state = 'replaced', decided_at = ? WHERE id = ?", [now.toISOString(), id]);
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
  if (findDraft(db, id).state !== 'discarded') throw new PlainError('This draft was not discarded.');
  db.run("UPDATE claude_draft SET state = 'waiting', decided_at = NULL WHERE id = ?", [id]);
}

const draftInfo = (row: DraftRow): DraftInfo => ({
  id: row.id,
  type: row.type,
  title: row.title,
  unitName: row.unit_name,
  receivedAt: row.received_at,
  state: row.state as DraftInfo['state'],
});

const isEdited = (row: DraftRow): boolean => row.content !== row.received || row.left_out !== '[]';

const DRAFT_GONE = 'That draft is no longer there.';

/** Refuses one that was replaced, so that she never decides about something other than what she was reading. */
function findDraft(db: Db, id: string): DraftRow {
  const row = db.get<DraftRow>(`${SELECT_DRAFTS} WHERE draft.id = ?`, [id]);
  if (!row) throw new PlainError(DRAFT_GONE);
  if (row.state === 'replaced') throw new PlainError('Claude has sent a newer version of this draft.');
  return row;
}

function findWaiting(db: Db, id: string): DraftRow {
  const row = findDraft(db, id);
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
