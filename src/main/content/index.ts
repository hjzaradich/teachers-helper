// The content that ships with the app, checked as it is loaded. The files belong to whoever writes them.
import { z } from 'zod';
import {
  schoolQuestionSchema,
  starterChecklistSchema,
  starterCommentSchema,
  starterLabSchema,
  starterRubricSchema,
  type SchoolQuestion,
  type StarterChecklist,
  type StarterComment,
  type StarterLab,
  type StarterRubric,
} from '../../shared/content-formats';
import type { SafetyStep } from '../../shared/types';
import checklists from './checklists.json';
import comments from './comments.json';
import rubrics from './rubrics.json';
import safetyCheck from './safety-check.json';
import questions from './school-questions.json';

// Every file in the folder, so that a new lab needs no change here.
const labFiles = import.meta.glob('./labs/*.json', { eager: true, import: 'default' });

const safetyStepSchema = z.strictObject({
  key: z.enum(['sds', 'risks', 'actions', 'trial-run'] satisfies SafetyStep[]),
  title: z.string().min(1),
  detail: z.string().min(1),
});

export const starterLabs: StarterLab[] = z.array(starterLabSchema).parse(Object.values(labFiles));
export const starterChecklists: StarterChecklist[] = z.array(starterChecklistSchema).parse(checklists);
export const starterRubrics: StarterRubric[] = z.array(starterRubricSchema).parse(rubrics);
export const starterComments: StarterComment[] = z.array(starterCommentSchema).parse(comments);
export const schoolQuestions: SchoolQuestion[] = z.array(schoolQuestionSchema).parse(questions);
export const safetySteps: z.infer<typeof safetyStepSchema>[] = z.array(safetyStepSchema).parse(safetyCheck);
