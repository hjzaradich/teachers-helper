import { z } from 'zod';
import type { Ask } from '../../../shared/contract/handoff';
import { requestSchema } from '../../handoff/formats';
import type { JobTypeName } from '../../handoff/job-types';
import { labDraftInputSchema, labDraftJob } from '../../handoff/lab-draft';
import { lessonOutlineInputSchema } from '../../handoff/lesson-outline';
import { questionSetInputSchema } from '../../handoff/question-set';
import { rubricDraftInputSchema } from '../../handoff/rubric-draft';
import { slideDeckInputSchema } from '../../handoff/slide-deck';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { FeatureContext } from '../context';
import type { HandoffEngine } from './engine';
import { notReady } from './not-ready';
import { addJob, changeJob, getJob, markJob, newJobId, removeJob, type NewJob } from './store';
import type { HandoffParts } from '.';

// From a form to a job, and everything she does with a job until its answer comes.

const UNLOCKED = { requiresUnlocked: true };

const idSchema = z.string().min(1).max(100);
const jobSchema = z.strictObject({ jobId: idSchema });
// As many as a request can hold.
const jobsSchema = z.strictObject({ jobIds: z.array(idSchema).min(1).max(50) });
const unitId = idSchema.nullable();

// The limits are those of the jobs themselves. What the app adds to a job is not taken from a window.
const askSchema: z.ZodType<Ask> = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('lab-draft'), unitId, input: labDraftInputSchema }),
  z.strictObject({
    type: z.literal('lesson-outline'),
    unitId,
    input: lessonOutlineInputSchema.omit({ materials: true }),
    materialIds: z.array(idSchema).max(20),
  }),
  z.strictObject({ type: z.literal('question-set'), unitId, input: questionSetInputSchema }),
  z.strictObject({
    type: z.literal('slide-deck'),
    unitId,
    outlineId: idSchema,
    day: slideDeckInputSchema.shape.day,
    maxSlides: slideDeckInputSchema.shape.maxSlides,
    notes: slideDeckInputSchema.shape.notes,
  }),
  z.strictObject({
    type: z.literal('rubric-draft'),
    unitId,
    input: rubricDraftInputSchema,
    materialId: idSchema.nullable(),
    sendFile: z.boolean(),
  }),
]);

/** What a job can be made from, besides the form. */
type Sources = Pick<FeatureContext, 'vault'> & Pick<HandoffParts, 'files'>;

type Builders = {
  [T in JobTypeName]: (ask: Extract<Ask, { type: T }>, jobId: string, from: Sources) => NewJob | Promise<NewJob>;
};

const BUILDERS: Builders = {
  'lab-draft': (ask, jobId) => ({ ask, job: labDraftJob(jobId, titleFrom(ask.input.idea), ask.input), files: [] }),
  'lesson-outline': notReady,
  'question-set': notReady,
  'slide-deck': notReady,
  'rubric-draft': notReady,
};

/** Turns a form into a job. Throws a PlainError if something it needs cannot be read. */
export async function buildJob(ask: Ask, jobId: string, from: Sources): Promise<NewJob> {
  const build = BUILDERS[ask.type] as (ask: Ask, jobId: string, from: Sources) => NewJob | Promise<NewJob>;
  return build(ask, jobId, from);
}

const TITLE_LENGTH = 80;

/** What she typed, on one line and not too long, cut between two words. */
function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  const characters = [...line];
  if (characters.length <= TITLE_LENGTH) return line;
  const start = characters.slice(0, TITLE_LENGTH).join('');
  return `${start.replace(/ [^ ]*$/, '')}…`;
}

export function registerAsk({ vault, clock }: FeatureContext, { files }: HandoffParts, engine: HandoffEngine): void {
  const sources: Sources = { vault, files };

  handle(
    'handoff:ask',
    z.strictObject({ jobId: idSchema.nullable(), ask: askSchema }),
    async ({ jobId, ask }) => {
      const id = jobId ?? newJobId();
      const made = await buildJob(ask, id, sources);
      vault.write((db) => (jobId === null ? void addJob(db, made, clock.now()) : changeJob(db, id, made)), ['handoff_job']);
      return { jobId: id };
    },
    UNLOCKED,
  );
  handle('handoff:getAsk', jobSchema, ({ jobId }) => vault.read((db) => getJob(db, jobId).ask), UNLOCKED);
  handle(
    'handoff:askAgain',
    jobSchema,
    async ({ jobId }) => {
      const { ask } = vault.read((db) => getJob(db, jobId));
      const made = await buildJob(ask, newJobId(), sources);
      vault.write(
        (db) => {
          const { state } = getJob(db, jobId);
          if (state === 'outbox') throw new PlainError('This request has not been sent yet.');
          // One that has an answer stays as it is, with its draft.
          if (state !== 'answered') markJob(db, jobId, 'closed', clock.now());
          addJob(db, made, clock.now());
        },
        ['handoff_batch', 'handoff_job'],
      );
      engine.changed();
      return { jobId: made.job.id };
    },
    UNLOCKED,
  );
  handle(
    'handoff:removeJob',
    jobSchema,
    ({ jobId }) => {
      vault.write((db) => removeJob(db, jobId, clock.now()), ['handoff_batch', 'handoff_job']);
      engine.changed();
    },
    UNLOCKED,
  );
  handle('handoff:send', jobsSchema, ({ jobIds }) => engine.send(jobIds), UNLOCKED);

  // Nothing stands behind these yet. What they take is checked all the same.
  handle('handoff:preview', jobsSchema, notReady, UNLOCKED);
  // As long as the name of a file can be.
  handle('handoff:openFile', jobSchema.extend({ name: z.string().min(1).max(255) }), notReady, UNLOCKED);
  handle('handoff:topicLabels', z.void(), notReady, UNLOCKED);
  handle('handoff:showFolder', z.void(), notReady, UNLOCKED);
  handle('handoff:showRequest', z.strictObject({ batchId: requestSchema.shape.batchId }), notReady, UNLOCKED);
}
