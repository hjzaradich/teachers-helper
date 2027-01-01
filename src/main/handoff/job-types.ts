import type { z } from 'zod';
import { labContentSchema } from '../../shared/content-formats';
import { lessonOutlineSchema, questionSetSchema, rubricDraftSchema, slideDeckSchema } from '../../shared/draft-formats';
import type { HandoffJob } from './formats';
import { labDraftInputSchema } from './lab-draft';
import { lessonOutlineInputSchema, lookAtOutline } from './lesson-outline';
import { lookAtQuestions, questionSetInputSchema } from './question-set';
import { lookAtRubric, rubricDraftInputSchema } from './rubric-draft';
import { lookAtSlides, slideDeckInputSchema } from './slide-deck';

function jobType<I, O>(input: z.ZodType<I>, output: z.ZodType<O>, lookAt: (output: O, input: I) => string[]) {
  return {
    input,
    output,
    /**
     * Reads one output of a result with the app's own schema. Throws if it does not fit. `job` is the one
     * the app sent, as the app kept it. `lookAt` is what to show the teacher next to the draft.
     */
    read(job: HandoffJob, value: unknown): { draft: O; lookAt: string[] } {
      const draft = output.parse(value);
      return { draft, lookAt: lookAt(draft, input.parse(job.input)) };
    },
  };
}

/** Every job the app can ask Claude for, by the `type` of its job. */
export const JOB_TYPES = {
  'lab-draft': jobType(labDraftInputSchema, labContentSchema, () => []),
  'rubric-draft': jobType(rubricDraftInputSchema, rubricDraftSchema, lookAtRubric),
  'lesson-outline': jobType(lessonOutlineInputSchema, lessonOutlineSchema, lookAtOutline),
  'slide-deck': jobType(slideDeckInputSchema, slideDeckSchema, lookAtSlides),
  'question-set': jobType(questionSetInputSchema, questionSetSchema, lookAtQuestions),
};
export type JobTypeName = keyof typeof JOB_TYPES;
