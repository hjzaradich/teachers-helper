import { questionSetSchema, type QuestionSet } from '../../../shared/draft-formats';
import { PlainError } from '../../plain-error';
import type { Approver } from '../handoff/approve';
import { firstMissing } from './missing';
import { addPlan, type PlanKind } from './saved-plans';

/** In the words of the questions' editor. */
export const missingInQuestions = (content: unknown): string | null =>
  firstMissing(questionSetSchema, content, {
    whole: 'The question set',
    rows: { hooks: 'opening question', checkIns: 'check-in', choices: 'choice' },
    lettered: ['choices'],
    needs: {
      title: 'a title',
      hooks: 'a list of opening questions',
      checkIns: 'a list of check-ins',
      question: 'the question',
      howToUse: 'text under “How to run it”',
      listenFor: 'text under “Listen for”',
      choices: 'a list of choices',
      'choices[]': 'text',
      answer: 'an answer',
      explanation: 'text under “Why”',
    },
    many: { hooks: 'opening questions', checkIns: 'check-ins', choices: 'choices' },
    // With choices she does not write the answer, she picks it.
    instead: (place, field, row) =>
      field === 'answer' && Array.isArray(row.choices) && row.choices.length > 0 ? `${place}: choose the right answer.` : null,
    otherwise: 'Something in this question set is missing or too long.',
  });

export const QUESTIONS: PlanKind<QuestionSet> = {
  table: 'question_set',
  key: 'questions',
  gone: 'That question set is no longer there.',
  schema: questionSetSchema,
  missing: missingInQuestions,
};

/** Saves only the questions she keeps. The places in `leftOut` count from 0, as in "hooks.2". */
export const questionsApprover: Approver = {
  tables: [QUESTIONS.table],
  missing: missingInQuestions,
  approve({ db, unitId, content, leftOut, now }) {
    const { title, hooks, checkIns } = content as QuestionSet;
    const kept = {
      title,
      hooks: hooks.filter((_, i) => !leftOut.includes(`hooks.${i}`)),
      checkIns: checkIns.filter((_, i) => !leftOut.includes(`checkIns.${i}`)),
    };
    if (kept.hooks.length + kept.checkIns.length === 0) {
      throw new PlainError('Keep at least one question, then approve it again.');
    }
    return addPlan(db, QUESTIONS, { unitId, content: kept }, now);
  },
};
