import { z } from 'zod';
import type { Ask } from '../../../shared/contract/handoff';
import { requestSchema } from '../../handoff/formats';
import type { JobTypeName } from '../../handoff/job-types';
import { labDraftInputSchema, labDraftJob } from '../../handoff/lab-draft';
import { lessonOutlineInputSchema, lessonOutlineJob } from '../../handoff/lesson-outline';
import { questionSetInputSchema, questionSetJob } from '../../handoff/question-set';
import { rubricDraftInputSchema, rubricDraftJob } from '../../handoff/rubric-draft';
import { slideDeckInputSchema, slideDeckJob } from '../../handoff/slide-deck';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import type { FeatureContext } from '../context';
import { readDirections, whyNotSent } from './ask-directions';
import { filesBefore, formBefore, namesBefore, readMaterials, type KeptRubricAsk } from './ask-materials';
import { openOwnFile, showFolder, showRequest } from './ask-open';
import { readOutline } from './ask-outline';
import { previewOf } from './ask-preview';
import type { HandoffEngine } from './engine';
import { addJob, changeJob, getJob, holdJob, listBatches, markJob, newJobId, removeJob, type NewJob, type StoredJob } from './store';
import { topicLabels } from './topic-labels';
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
  z.strictObject({
    type: z.literal('question-set'),
    unitId,
    // Without its rule about a unit or a topic, which is told in a sentence below.
    input: z.strictObject(questionSetInputSchema.shape).refine(({ hooks, checkIns }) => hooks + checkIns > 0),
  }),
  z.strictObject({
    type: z.literal('slide-deck'),
    unitId,
    outlineId: idSchema,
    day: slideDeckInputSchema.shape.day,
    maxSlides: slideDeckInputSchema.shape.maxSlides,
    notes: slideDeckInputSchema.shape.notes,
  }),
  z
    .strictObject({
      type: z.literal('rubric-draft'),
      unitId,
      input: rubricDraftInputSchema,
      materialId: idSchema.nullable(),
      sendFile: z.boolean(),
    })
    // The directions come from one place. That there are none is told in a sentence below.
    .refine(({ materialId, sendFile, input }) => (materialId === null ? !sendFile : input.directions === '')),
]);

/** What a job can be made from, besides the form. */
type Sources = Pick<FeatureContext, 'vault'> &
  Pick<HandoffParts, 'files'> & {
    /** The request that is changed, or asked for again. */
    before?: StoredJob;
    /** It is asked for again just as it was, so there is no form to change anything in. */
    again?: boolean;
  };

type Builders = {
  [T in JobTypeName]: (ask: Extract<Ask, { type: T }>, jobId: string, from: Sources) => NewJob | Promise<NewJob>;
};

const BUILDERS: Builders = {
  'lab-draft': (ask, jobId) => ({ ask, job: labDraftJob(jobId, titleFrom(ask.input.idea), ask.input), files: [] }),
  'lesson-outline': async (ask, jobId, { vault, files, before, again }) => {
    vault.read((db) => checkTopics(db, ask, before));
    const materials = await readMaterials(ask, { vault, files, names: namesBefore(before), again });
    return { ask, job: lessonOutlineJob(jobId, titleFrom(ask.input.topic), { ...ask.input, materials }), files: [] };
  },
  'question-set': (ask, jobId) => {
    const { input } = ask;
    const about = input.topic || input.unit;
    if (!about) throw new PlainError('Questions need a topic or the name of a unit. Fill in one of them.');
    return { ask, job: questionSetJob(jobId, titleFrom(about), input), files: [] };
  },
  'slide-deck': (ask, jobId, { vault, again }) => {
    const { day, maxSlides, notes } = ask;
    const outline = vault.read((db) => readOutline(db, ask, again));
    // She may ask for each day on its own.
    const title = titleFrom(outline.title) + (day === null ? '' : `, day ${day}`);
    return { ask, job: slideDeckJob(jobId, title, { outline, day, maxSlides, notes }), files: [] };
  },
  'rubric-draft': async (ask, jobId, { vault, files, before, again }) => {
    const { directions, files: along, file } = await readDirections(ask, { vault, files, names: namesBefore(before), again });
    const kept: KeptRubricAsk = { ...ask, file };
    const attachments = along.map(({ name }) => `files/${name}`);
    return { ask: kept, job: rubricDraftJob(jobId, titleFrom(ask.input.assignment), { ...ask.input, directions }, attachments), files: along };
  },
};

/** So that nothing but topics of her comment bank can go as one. Those that are in the request already may be gone from it. */
function checkTopics(db: Db, { unitId, input }: Extract<Ask, { type: 'lesson-outline' }>, before: StoredJob | undefined): void {
  const known = new Set(topicLabels(db, unitId));
  if (before?.ask.type === 'lesson-outline') before.ask.input.misconceptions.forEach((topic) => known.add(topic));
  const gone = input.misconceptions.find((topic) => !known.has(topic));
  if (gone !== undefined) throw new PlainError(`“${gone}” is no longer in your comment bank. Take off its tick, and try again.`);
}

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

export function registerAsk({ vault, clock, settings }: FeatureContext, { files }: HandoffParts, engine: HandoffEngine): void {
  const sources: Sources = { vault, files };

  handle(
    'handoff:ask',
    z.strictObject({ jobId: idSchema.nullable(), ask: askSchema }),
    async ({ jobId, ask }) => {
      const id = jobId ?? newJobId();
      const before = jobId === null ? undefined : vault.read((db) => getJob(db, jobId));
      const made = await buildJob(ask, id, { ...sources, before });
      vault.write((db) => (jobId === null ? void addJob(db, made, clock.now()) : changeJob(db, id, made)), ['handoff_job']);
      return { jobId: id };
    },
    UNLOCKED,
  );
  handle(
    'handoff:getAsk',
    jobSchema,
    ({ jobId }) => {
      const before = vault.read((db) => getJob(db, jobId));
      return { ask: formBefore(before), files: filesBefore(before) };
    },
    UNLOCKED,
  );
  handle(
    'handoff:askAgain',
    jobSchema,
    async ({ jobId }) => {
      const before = vault.read((db) => getJob(db, jobId));
      const made = await buildJob(before.ask, newJobId(), { ...sources, before, again: true });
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
  handle(
    'handoff:send',
    jobsSchema,
    async ({ jobIds }) => {
      for (const job of vault.read((db) => jobIds.map((id) => getJob(db, id)))) {
        const reason = await whyNotSent(job, sources);
        if (reason === null) continue;
        if (vault.state() === 'unlocked') vault.write((db) => holdJob(db, job.id, reason), ['handoff_job']);
        throw new PlainError(reason);
      }
      await engine.send(jobIds);
    },
    UNLOCKED,
  );

  handle(
    'handoff:preview',
    jobsSchema,
    ({ jobIds }) => vault.read((db) => jobIds.map((id) => previewOf(getJob(db, id)))),
    UNLOCKED,
  );
  handle(
    'handoff:openFile',
    // As long as the name of a file can be.
    jobSchema.extend({ name: z.string().min(1).max(255) }),
    async ({ jobId, name }) => {
      // The name only chooses among the files of the job. Where the file is, the library says.
      const file = vault.read((db) => getJob(db, jobId)).files.find((one) => one.name === name);
      if (!file) throw new PlainError('This file is not part of the request.');
      await openOwnFile((await files.pathOf(file.materialId)).path);
    },
    UNLOCKED,
  );
  handle('handoff:showFolder', z.void(), () => showFolder(settings.get().handoffDir), UNLOCKED);
  handle(
    'handoff:showRequest',
    z.strictObject({ batchId: requestSchema.shape.batchId }),
    ({ batchId }) => {
      const batch = vault.read(listBatches).find(({ id }) => id === batchId);
      if (!batch) throw new PlainError('That request is no longer there.');
      return showRequest(batchId, [batch.dir, settings.get().handoffDir]);
    },
    UNLOCKED,
  );
  handle('handoff:topicLabels', z.strictObject({ unitId }), (from) => vault.read((db) => topicLabels(db, from.unitId)), UNLOCKED);
}
