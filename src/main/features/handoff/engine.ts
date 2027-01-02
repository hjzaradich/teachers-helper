import { createHash } from 'node:crypto';
import type { ImportAnswer } from '../../../shared/contract/handoff';
import { forClaude, requestSchema, type HandoffJob, type HandoffRequest } from '../../handoff/formats';
import { readResult, type Answer, type ReadResult } from '../../handoff/read-result';
import { broadcast } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import type { FeatureContext, TeachingFiles } from '../context';
import { attachmentNames, codeOf, type BatchFile, type HandoffFolder } from './folder';
import {
  addDraft,
  batchFiles,
  batchJobs,
  changeJob,
  deleteOldBatches,
  draftsOfJob,
  getJob,
  hasReceived,
  holdJob,
  listBatches,
  makeBatch,
  markCleared,
  markJob,
  markRead,
  markWritten,
  moveBatch,
  oldBatches,
  putBack,
  type StoredBatch,
} from './store';

// Requests out, answers in, and the folder cleared behind them. The database says what is so, and the folder
// follows it: nothing goes into the folder, and nothing is deleted there, before the data behind it is saved.
// She can choose another folder while batches are out, so each batch belongs to the folder it was sent to.
// While the app is locked the engine does nothing. Work on the disk can go on past a lock, so after each wait
// it looks again at what the database says by then.

/** What an answer changes. */
export const HANDOFF_TABLES = ['handoff_batch', 'handoff_job', 'claude_draft'];

const KEEP_MS = 60 * 24 * 60 * 60 * 1000;

const DID_NOT_FIT = "Claude's answer did not fit. Ask again.";
const NOT_SENT = 'This was not sent, because the app was closed or locked in between. Send it again.';
const NOT_SAVED = 'Your data could not be saved, so this was not sent. Check that the disk is not full, then try again.';
const GONE = 'Your data was put back to an earlier time while this was being sent, so it was not sent.';
const CHANGED = 'A request was changed while it was being sent. Send it again.';
const HAD_ALREADY = 'You have this answer already.';

type Refusal = Extract<ReadResult, { ok: false }>['why'];
type Problem = Refusal | 'unreadable';

const ASK_TO_SAVE = 'Ask Claude to save it again.';
const IN_FOLDER: Record<Problem, string> = {
  'too-big': `Claude's answer in the hand-off folder is too big. ${ASK_TO_SAVE}`,
  unreadable: `Claude's answer in the hand-off folder cannot be read. Wait a little. If this stays, ask Claude to save it again.`,
  'not-json': `Claude's answer in the hand-off folder is damaged or not complete. ${ASK_TO_SAVE}`,
  'not-a-result': `Claude's answer in the hand-off folder is not in the form the app needs. ${ASK_TO_SAVE}`,
  newer: "Claude's answer in the hand-off folder is for a newer version of Teacher's Helper. Install the newest version first.",
  'unknown-batch': `Claude's answer in the hand-off folder belongs to another request. ${ASK_TO_SAVE}`,
};
const BY_HAND: Record<Refusal, string> = {
  'too-big': 'This is too big to be an answer from Claude.',
  'not-json': 'This is not an answer from Claude, or not all of it. Bring in the whole file, or the whole text.',
  'not-a-result': 'This is not an answer from Claude that the app can use. Ask Claude to make it again.',
  newer: "This answer is for a newer version of Teacher's Helper. Install the newest version first.",
  'unknown-batch': 'This answers a request that this app did not send, or has deleted since.',
};

interface EngineOptions {
  ctx: FeatureContext;
  files: TeachingFiles;
  /** Makes the one for a hand-off folder in this place. It has to call `fromFolder` and `foundProblem`. */
  folderAt(dir: string): HandoffFolder;
}

export class HandoffEngine {
  private readonly vault: FeatureContext['vault'];
  private readonly files: TeachingFiles;
  private readonly folderAt: EngineOptions['folderAt'];
  private readonly now: () => Date;
  private readonly chosenDir: () => string;

  /** By place: the chosen one, and earlier ones. They stay, because each does its own work in turn. */
  private readonly folders = new Map<string, HandoffFolder>();
  /** Batches that are being written to the folder just now. */
  private readonly sending = new Set<string>();
  /** Batches that could not be cleared. They wait for the next unlock. */
  private readonly notNow = new Set<string>();
  /** What is wrong with the file that is there for a batch. */
  private readonly problems = new Map<string, Problem>();
  private readonly arrivals: ((added: number) => void)[] = [];
  private clearing = false;
  private clearAgain = false;

  constructor({ ctx, files, folderAt }: EngineOptions) {
    this.vault = ctx.vault;
    this.files = files;
    this.folderAt = folderAt;
    this.now = () => ctx.clock.now();
    this.chosenDir = () => ctx.settings.get().handoffDir;
    ctx.onDay(() => this.start());
    ctx.settings.onChange(() => this.changed()); // the folder may be another
    ctx.vault.on('state', (state) => {
      if (state !== 'locked') return;
      this.folders.forEach((folder) => folder.stop());
      this.problems.clear();
    });
  }

  /** Calls `fn` with the number of new drafts whenever an answer with any came through the folder. */
  onArrival(fn: (added: number) => void): void {
    this.arrivals.push(fn);
  }

  /** What is wrong in the folder, in a sentence for her, while an answer is still awaited. To be called while unlocked. */
  problem(): string | null {
    const found = this.batches().find(({ id, waiting }) => waiting && this.problems.has(id));
    return found ? IN_FOLDER[this.problems.get(found.id)!] : null;
  }

  /** Looks for answers now, for when she may be waiting for one. */
  look(): void {
    void this.lookNow();
  }

  private async lookNow(): Promise<void> {
    // One that watches nothing, as all do while locked, has nothing to do.
    await Promise.all([...this.folders.values()].map((folder) => folder.lookNow()));
  }

  /** To be called after each change to a job or a draft that the engine has not made itself. */
  changed(): void {
    if (!this.isUnlocked()) return;
    this.watch();
    this.clearSoon();
  }

  /** Every batch is looked for in the chosen folder, and in the one it was sent to if that is another. */
  private watch(): void {
    const batches = this.batches();
    const chosen = this.chosenDir();
    for (const dir of new Set([chosen, ...batches.map((batch) => batch.dir)])) {
      this.at(dir).watch(batches.filter((batch) => dir === chosen || batch.dir === dir).map(({ id, waiting }) => ({ id, waiting })));
    }
    for (const [dir, folder] of this.folders) {
      if (dir !== chosen && !batches.some((batch) => batch.dir === dir)) folder.stop();
    }
  }

  /** At every unlock, and when a new day begins. */
  private start(): void {
    this.notNow.clear();
    const before = new Date(this.now().getTime() - KEEP_MS);
    if (this.vault.read((db) => oldBatches(db, before)).length > 0) {
      this.vault.write((db) => deleteOldBatches(db, before), HANDOFF_TABLES);
    }
    this.changed();
    this.settleUnwritten().catch((error) => console.error('The requests that were sent could not be checked:', codeOf(error)));
  }

  // Send.

  /**
   * Sends these jobs as one batch. One whose file cannot be read stays in the outbox with the reason, and the others
   * go. Throws a PlainError if nothing was sent.
   */
  async send(jobIds: string[]): Promise<void> {
    const { ready, paths, reason } = await this.findFiles([...new Set(jobIds)]);
    if (ready.length === 0 && reason !== null) throw new PlainError(reason);

    const dir = this.chosenDir();
    const now = this.now();
    const { request, files } = this.vault.write((db) => {
      const files = nameFiles(db, ready, paths);
      const batchId = makeBatch(db, ready, dir, now);
      return { request: requestFor(batchId, batchJobs(db, batchId)!, now), files };
    }, HANDOFF_TABLES);

    const { batchId } = request;
    this.sending.add(batchId);
    try {
      await this.vault.flush().catch(() => {
        throw new PlainError(NOT_SAVED);
      });
      await this.at(dir).send(request, files);
      // If it was locked meanwhile, the next unlock finds the request in the folder.
      if (this.isUnlocked()) {
        if (!this.find(batchId)) {
          // Nobody would know an answer to it.
          await this.at(dir).clear(batchId, files.map(({ name }) => name), null).catch(() => {}); // logged already
          throw new PlainError(GONE);
        }
        this.vault.write((db) => markWritten(db, batchId, this.now()), HANDOFF_TABLES);
      }
    } catch (error) {
      const why = error instanceof PlainError ? error.message : NOT_SENT;
      // `putBack` gives false if an answer shows that Claude has it all the same.
      if (!this.find(batchId) || this.vault.write((db) => putBack(db, batchId, why), HANDOFF_TABLES)) throw error;
    } finally {
      this.sending.delete(batchId);
      this.changed();
    }
  }

  /** Where the files of these jobs are, and which jobs have all of theirs. `reason` is the first that was found. */
  private async findFiles(ids: string[]): Promise<{ ready: string[]; paths: Map<string, string>; reason: string | null }> {
    const paths = new Map<string, string>();
    const held = new Map<string, string>();
    for (const id of ids) {
      const { files } = this.vault.read((db) => getJob(db, id));
      try {
        for (const { materialId } of files) paths.set(materialId, (await this.files.pathOf(materialId)).path);
      } catch (error) {
        if (!(error instanceof PlainError)) throw error;
        held.set(id, error.message);
      }
    }
    if (held.size > 0) {
      this.vault.write((db) => held.forEach((reason, id) => holdJob(db, id, reason)), ['handoff_job']);
    }
    const [reason = null] = held.values();
    return { ready: ids.filter((id) => !held.has(id)), paths, reason };
  }

  /** After a crash or a lock, a batch can be in the data without a word on whether it reached the folder. */
  private async settleUnwritten(): Promise<void> {
    for (const batch of this.batches()) {
      if (batch.writtenAt !== null || this.sending.has(batch.id)) continue;
      const found = await this.wasWritten(batch).catch((error) => {
        console.error('A request could not be looked for:', batch.id, codeOf(error));
        return null;
      });
      // Null while nobody can say, such as with its disk not connected.
      if (found === null) continue;
      if (!this.isUnlocked()) return;
      this.vault.write((db) => {
        // An answer that she brought in by hand shows the same as the folder does.
        if (found || !putBack(db, batch.id, NOT_SENT)) markWritten(db, batch.id, this.now());
      }, HANDOFF_TABLES);
    }
    this.changed();
  }

  private async wasWritten({ id, dir }: StoredBatch): Promise<boolean | null> {
    const there = await this.at(dir).has(id);
    if (there === true) return true;
    const chosen = this.chosenDir();
    if (chosen !== dir && (await this.at(chosen).has(id)) === true) return true;
    return there === 'away' ? null : there;
  }

  // Import.

  /** An answer that she brings in herself. Throws a PlainError if it is none. */
  take(bytes: Uint8Array): ImportAnswer {
    const result = this.vault.read((db) => readResult(bytes, (id) => batchJobs(db, id)));
    if (!result.ok) throw new PlainError(BY_HAND[result.why]);
    const { batchId, answers, unanswered } = result;
    const news = this.newsIn(answers);
    if (news.length > 0) {
      this.vault.write((db) => this.store(db, news), HANDOFF_TABLES);
      this.problems.delete(batchId);
      this.changed();
    }
    return { added: countDone(news), message: messageFor(answers, news, unanswered.length) };
  }

  /** For the folder's `onResult`. False while it is locked, and the answer is then offered again after the unlock. */
  async fromFolder(batchId: string, bytes: Uint8Array): Promise<boolean> {
    if (!this.isUnlocked()) return false;
    const sha = createHash('sha256').update(bytes).digest('hex');
    if (this.find(batchId)?.readSha === sha) {
      this.setProblem(batchId, null);
      return true;
    }
    const result = this.vault.read((db) => readResult(bytes, (id) => batchJobs(db, id)));
    if (!result.ok || result.batchId !== batchId) {
      this.setProblem(batchId, result.ok ? 'unknown-batch' : result.why);
      return true;
    }
    const news = this.newsIn(result.answers);
    this.vault.write((db) => {
      this.store(db, news);
      markRead(db, batchId, sha, this.now());
    }, HANDOFF_TABLES);
    this.setProblem(batchId, null);
    this.changed();
    const added = countDone(news);
    if (added > 0) this.arrivals.forEach((fn) => fn(added));
    return true;
  }

  /** For the folder's `onProblem`. */
  foundProblem(batchId: string, why: 'too-big' | 'unreadable'): void {
    if (this.isUnlocked()) this.setProblem(batchId, why);
  }

  private setProblem(batchId: string, problem: Problem | null): void {
    if ((this.problems.get(batchId) ?? null) === problem) return;
    if (problem) {
      console.error('A result cannot be used:', batchId, problem);
      this.problems.set(batchId, problem);
    } else {
      this.problems.delete(batchId);
    }
    // Not a table: it is about the folder, and is not kept.
    broadcast('data:changed', { tables: ['handoff'] });
  }

  /** The answers that say something she has not had before. */
  private newsIn(answers: Answer[]): Answer[] {
    return this.vault.read((db) =>
      answers.filter((answer) => {
        if (answer.state === 'done') return !hasReceived(db, answer.jobId, answer.content);
        const { state, reason } = getJob(db, answer.jobId);
        return state === 'sent' || (state === 'failed' && reason !== reasonOf(answer));
      }),
    );
  }

  private store(db: Db, news: Answer[]): void {
    const now = this.now();
    for (const answer of news) {
      const { jobId } = answer;
      if (answer.state !== 'done') {
        markJob(db, jobId, 'failed', now, reasonOf(answer));
        continue;
      }
      markJob(db, jobId, 'answered', now);
      const before = draftsOfJob(db, jobId).at(-1);
      const untouched = before?.state === 'waiting' && !before.edited;
      addDraft(db, { jobId, content: answer.content, note: answer.note, replaces: untouched ? before.id : undefined }, now);
    }
  }

  // Clear.

  /** Clears every finished batch from the folder, one after the other. */
  private clearSoon(): void {
    if (this.clearing) {
      this.clearAgain = true;
      return;
    }
    this.clearing = true;
    void this.clearFinished()
      .catch((error) => console.error('The hand-off folder could not be cleared:', codeOf(error)))
      .finally(() => {
        this.clearing = false;
        if (!this.clearAgain) return;
        this.clearAgain = false;
        this.clearSoon();
      });
  }

  private toClear(): StoredBatch[] {
    return this.batches().filter(
      ({ id, finished, clearedAt }) => finished && clearedAt === null && !this.sending.has(id) && !this.notNow.has(id),
    );
  }

  private async clearFinished(): Promise<void> {
    if (this.toClear().length === 0) return;
    // Something can have come that nobody has read yet.
    await this.lookNow();
    for (const batch of this.toClear()) {
      const done = await this.clear(batch).catch((error) => {
        console.error('A request was not cleared:', batch.id, codeOf(error));
        return false;
      });
      if (!done) this.notNow.add(batch.id);
    }
  }

  /** False if it has to be tried again at the next unlock. */
  private async clear({ id, dir, readSha }: StoredBatch): Promise<boolean> {
    // What is saved below. If more has come or been decided by then, `changed` was called, and this runs again.
    const isSame = (batch: StoredBatch | undefined) => batch?.finished === true && batch.readSha === readSha;
    const current = () => this.find(id);
    if (!isSame(current())) return true;
    const chosen = this.chosenDir();
    const moved = chosen !== dir && (await this.wasMoved(id, dir, chosen));
    if (!isSame(current())) return true;
    if (moved) {
      // Saved before anything is deleted, because nothing would tell of the move after that.
      this.vault.write((db) => moveBatch(db, id, chosen), ['handoff_batch']);
      this.watch();
    }
    const names = this.vault.read((db) => batchFiles(db, id));
    await this.vault.flush();
    if (!isSame(current())) return true;
    for (const one of new Set([moved ? chosen : dir, chosen])) {
      if ((await this.at(one).clear(id, names, readSha)) === 'away') return false;
    }
    if (isSame(current())) this.vault.write((db) => markCleared(db, id, this.now()), ['handoff_batch']);
    return true;
  }

  /** True if she moved the folder that a batch was sent to, and chose it again in its new place. */
  private async wasMoved(batchId: string, from: string, to: string): Promise<boolean> {
    return (await this.at(to).has(batchId)) === true && (await this.at(from).has(batchId)) === 'away';
  }

  /** The hand-off folder in this place, which may be one that she chose earlier. */
  private at(dir: string): HandoffFolder {
    const folder = this.folders.get(dir) ?? this.folderAt(dir);
    this.folders.set(dir, folder);
    return folder;
  }

  private find(batchId: string): StoredBatch | undefined {
    return this.batches().find(({ id }) => id === batchId);
  }

  /** None while locked. */
  private batches(): StoredBatch[] {
    return this.isUnlocked() ? this.vault.read(listBatches) : [];
  }

  private isUnlocked(): boolean {
    return this.vault.state() === 'unlocked';
  }
}

/** Gives the files of all these jobs names that differ, and writes them into the jobs. Says where each is copied from. */
function nameFiles(db: Db, jobIds: string[], paths: Map<string, string>): BatchFile[] {
  const jobs = jobIds.map((id) => getJob(db, id));
  const names = attachmentNames(jobs.flatMap(({ files }) => files.map(({ name }) => name)));
  return jobs.flatMap(({ id, ask, job, files }) => {
    if (files.length === 0) return [];
    const named = files.map((file) => ({ ...file, name: names.shift()! }));
    changeJob(db, id, { ask, job: { ...job, attachments: named.map(({ name }) => `files/${name}`) }, files: named });
    return named.map(({ name, materialId }) => {
      const from = paths.get(materialId);
      if (from === undefined) throw new PlainError(CHANGED);
      return { name, from };
    });
  });
}

const requestFor = (batchId: string, jobs: HandoffJob[], now: Date): HandoffRequest =>
  requestSchema.parse({
    format: 'teachers-helper/request',
    version: 1,
    forClaude: forClaude(batchId),
    batchId,
    createdAt: now.toISOString(),
    jobs,
  });

const reasonOf = (answer: Exclude<Answer, { state: 'done' }>): string =>
  answer.state === 'failed' ? answer.reason : DID_NOT_FIT;

const countDone = (answers: Answer[]): number => answers.filter(({ state }) => state === 'done').length;

/** What there is to say about an answer that she brought in, or null if all of it is there as drafts. */
function messageFor(answers: Answer[], news: Answer[], unanswered: number): string | null {
  if (answers.length === 0) return 'There is no answer to your requests in this.';
  if (news.length === 0) return HAD_ALREADY;
  const failed = news.length - countDone(news);
  const said = [
    failed > 0 && `Claude could not do ${failed} of your requests. The reason is beside each.`,
    unanswered > 0 && `${unanswered} of your requests ${unanswered === 1 ? 'has' : 'have'} no answer in this.`,
  ].filter((text) => text !== false);
  return said.length > 0 ? said.join(' ') : null;
}
