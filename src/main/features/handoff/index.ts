import { stat } from 'node:fs/promises';
import { z } from 'zod';
import type { Ask } from '../../../shared/contract/handoff';
import { requestSchema, type HandoffJob } from '../../handoff/formats';
import { JOB_TYPES, type JobTypeName } from '../../handoff/job-types';
import { labDraftInputSchema } from '../../handoff/lab-draft';
import { lessonOutlineInputSchema } from '../../handoff/lesson-outline';
import { questionSetInputSchema } from '../../handoff/question-set';
import { rubricDraftInputSchema } from '../../handoff/rubric-draft';
import { slideDeckInputSchema } from '../../handoff/slide-deck';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { FeatureContext, TeachingFiles } from '../context';
import type { addClaudeLab } from '../labs/labs';
import { getDraft, getJob, handoffLists, jobOfDraft, listDrafts } from './store';

const UNLOCKED = { requiresUnlocked: true };

const idSchema = z.string().min(1).max(100);
const jobSchema = z.strictObject({ jobId: idSchema });
// As many as a request can hold.
const jobsSchema = z.strictObject({ jobIds: z.array(idSchema).min(1).max(50) });
const draftSchema = z.strictObject({ id: idSchema });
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

/** What the hand-off uses of other features. */
export interface HandoffParts {
  files: TeachingFiles;
  addClaudeLab: typeof addClaudeLab;
}

/** Called once, at start-up. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function registerHandoff({ vault, settings }: FeatureContext, _parts: HandoffParts): void {
  handle(
    'handoff:get',
    z.void(),
    async () => {
      const folderOk = await isFolder(settings.get().handoffDir);
      return { ...vault.read(handoffLists), folderOk, problem: null };
    },
    UNLOCKED,
  );
  handle('handoff:getAsk', jobSchema, ({ jobId }) => vault.read((db) => getJob(db, jobId).ask), UNLOCKED);
  handle('drafts:list', z.void(), () => vault.read(listDrafts), UNLOCKED);
  handle(
    'drafts:get',
    draftSchema,
    ({ id }) =>
      vault.read((db) => {
        const draft = getDraft(db, id);
        return { ...draft, lookAt: lookAt(jobOfDraft(db, id), draft) };
      }),
    UNLOCKED,
  );

  // Nothing stands behind these yet. What they take is checked all the same.
  handle('handoff:ask', z.strictObject({ jobId: idSchema.nullable(), ask: askSchema }), notReady, UNLOCKED);
  handle('handoff:askAgain', jobSchema, notReady, UNLOCKED);
  handle('handoff:removeJob', jobSchema, notReady, UNLOCKED);
  handle('handoff:preview', jobsSchema, notReady, UNLOCKED);
  // As long as the name of a file can be.
  handle('handoff:openFile', jobSchema.extend({ name: z.string().min(1).max(255) }), notReady, UNLOCKED);
  handle('handoff:topicLabels', z.void(), notReady, UNLOCKED);
  handle('handoff:send', jobsSchema, notReady, UNLOCKED);
  handle('handoff:showFolder', z.void(), notReady, UNLOCKED);
  handle('handoff:showRequest', z.strictObject({ batchId: requestSchema.shape.batchId }), notReady, UNLOCKED);
  handle('handoff:importFile', z.void(), notReady, UNLOCKED);
  // No limit here: a text that is too long must be told so in words, which reading it does.
  handle('handoff:importText', z.strictObject({ text: z.string() }), notReady, UNLOCKED);
  handle(
    'drafts:save',
    // An edit may leave a draft unfit for its schema. It is kept, and approving it says what is missing.
    draftSchema.extend({ content: z.json(), leftOut: z.array(z.string().max(100)).max(100) }),
    notReady,
    UNLOCKED,
  );
  handle('drafts:setUnit', draftSchema.extend({ unitId }), notReady, UNLOCKED);
  handle('drafts:approve', draftSchema, notReady, UNLOCKED);
  handle('drafts:discard', draftSchema, notReady, UNLOCKED);
  handle('drafts:bringBack', draftSchema, notReady, UNLOCKED);
}

function notReady(): never {
  throw new PlainError('This is not ready yet.');
}

const isFolder = (dir: string): Promise<boolean> =>
  stat(dir).then(
    (found) => found.isDirectory(),
    () => false,
  );

/** What deserves a second look. Nothing while an edit has left the draft unfit for its schema. */
function lookAt(job: HandoffJob, { type, content }: { type: JobTypeName; content: unknown }): string[] {
  if (!JOB_TYPES[type].output.safeParse(content).success) return [];
  return JOB_TYPES[type].read(job, content).lookAt;
}
