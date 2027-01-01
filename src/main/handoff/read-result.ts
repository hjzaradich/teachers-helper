import { z } from 'zod';
import { RESULT_MAX_BYTES, resultSchema, type HandoffJob } from './formats';
import { JOB_TYPES, type JobTypeName } from './job-types';

// From the bytes of a result to answers the app can keep. The bytes are untrusted, so nothing here
// throws for anything they hold.

export type Answer =
  /** `content` has been through the job type's own schema. */
  | { jobId: string; state: 'done'; note: string; content: unknown }
  /** `reason` is in Claude's words. */
  | { jobId: string; state: 'failed'; reason: string }
  /** It did not fit. */
  | { jobId: string; state: 'unusable' };

export type ReadResult =
  | { ok: true; batchId: string; answers: Answer[]; unanswered: string[] }
  | { ok: false; why: 'too-big' | 'not-json' | 'not-a-result' | 'newer' | 'unknown-batch' };

/** The result around its entries. Each entry is checked on its own, so that a faulty one spoils only itself. */
const envelopeSchema = resultSchema.extend({ jobs: z.array(z.unknown()).min(1).max(50) });

/** One entry of a result: its job's id, and what it says, or null if it does not fit. */
type Entry = { id: string; given: z.infer<typeof resultSchema.shape.jobs.element> | null };

/** An entry with no id to go by is left out. */
function entry(raw: unknown): Entry[] {
  if (typeof raw !== 'object' || raw === null || !('id' in raw) || typeof raw.id !== 'string') return [];
  try {
    return [{ id: raw.id, given: resultSchema.shape.jobs.element.safeParse(raw).data ?? null }];
  } catch {
    // A list long enough can overflow inside the check itself.
    return [{ id: raw.id, given: null }];
  }
}

/** Far deeper than any draft. The schema follows an output all the way down, and runs out of stack on a deep one. */
const MAX_DEPTH = 32;

function tooDeep(value: unknown): boolean {
  // A list of what is left to look at, so that looking cannot run out of stack itself.
  const left: [unknown, number][] = [[value, 1]];
  for (let next = left.pop(); next; next = left.pop()) {
    const [item, depth] = next;
    if (typeof item !== 'object' || item === null) continue;
    if (depth > MAX_DEPTH) return true;
    for (const inner of Object.values(item)) left.push([inner, depth + 1]);
  }
  return false;
}

/** Empties each output that is too deep to check, so that it spoils its own answer and no other. */
function dropDeepOutputs(raw: Record<string, unknown>) {
  if (!Array.isArray(raw.jobs)) return;
  for (const job of raw.jobs as unknown[]) {
    if (typeof job === 'object' && job !== null && 'output' in job && tooDeep(job.output)) job.output = null;
  }
}

function envelope(bytes: Uint8Array) {
  if (bytes.byteLength > RESULT_MAX_BYTES) return 'too-big';
  let raw: unknown;
  try {
    // Refuses bytes that are not UTF-8, and takes off a byte order mark.
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return 'not-json';
  }
  if (typeof raw !== 'object' || raw === null || !('format' in raw)) return 'not-a-result';
  if (raw.format !== 'teachers-helper/result') return 'not-a-result';
  if ('version' in raw && typeof raw.version === 'number' && raw.version > 1) return 'newer';
  dropDeepOutputs(raw as Record<string, unknown>);
  const parsed = envelopeSchema.safeParse(raw);
  if (!parsed.success) return 'not-a-result';
  const entries = parsed.data.jobs.flatMap(entry);
  // Two answers for one job: nothing says which is meant, even when one of them is faulty.
  if (new Set(entries.map((one) => one.id)).size !== entries.length) return 'not-a-result';
  return { batchId: parsed.data.batchId, entries };
}

function answer(job: HandoffJob, { given }: Entry): Answer {
  if (!given) return { jobId: job.id, state: 'unusable' };
  if (given.status === 'failed') return { jobId: job.id, state: 'failed', reason: given.reason };
  // `hasOwn`, so that a type such as `constructor` does not find something every object has.
  if (!Object.hasOwn(JOB_TYPES, job.type)) return { jobId: job.id, state: 'unusable' };
  try {
    const content: unknown = JOB_TYPES[job.type as JobTypeName].read(job, given.output).draft;
    return { jobId: job.id, state: 'done', note: given.note, content };
  } catch {
    return { jobId: job.id, state: 'unusable' };
  }
}

/**
 * `jobsOf` gives the jobs of a batch this app sent, as the app kept them, or null. Its errors are the
 * caller's own, and pass through.
 */
export function readResult(bytes: Uint8Array, jobsOf: (batchId: string) => HandoffJob[] | null): ReadResult {
  const result = envelope(bytes);
  if (typeof result === 'string') return { ok: false, why: result };
  const jobs = jobsOf(result.batchId);
  if (!jobs) return { ok: false, why: 'unknown-batch' };
  const answers = result.entries.flatMap((given) => {
    const job = jobs.find((one) => one.id === given.id);
    return job ? [answer(job, given)] : [];
  });
  const unanswered = jobs.filter((job) => !result.entries.some((given) => given.id === job.id)).map((job) => job.id);
  return { ok: true, batchId: result.batchId, answers, unanswered };
}

/** What she pasted from a chat: the text, or what is inside its one code block. */
export function pastedResult(text: string): Uint8Array {
  // Every character takes a byte or more, so this much is already too big, and is not worth splitting.
  const long = text.length > RESULT_MAX_BYTES;
  return new TextEncoder().encode(long ? text.slice(0, RESULT_MAX_BYTES + 1) : (codeBlock(text) ?? text));
}

/**
 * What is inside the only code block, or null if there is not exactly one whole block. A line of JSON
 * cannot start with backticks, because JSON holds no line break inside a text.
 */
function codeBlock(text: string): string | null {
  if (text.trimStart().startsWith('{')) return null;
  const blocks: string[] = [];
  let open: { fence: string; lines: string[] } | null = null;
  for (const line of text.split(/\r\n|\n|\r/)) {
    const fence = /^\s*(`{3,})([^`]*)$/.exec(line);
    if (!open) {
      if (fence) open = { fence: fence[1], lines: [] };
    } else if (fence && fence[1].length >= open.fence.length && !fence[2].trim()) {
      blocks.push(open.lines.join('\n'));
      open = null;
    } else {
      open.lines.push(line);
    }
  }
  return !open && blocks.length === 1 ? blocks[0] : null;
}
