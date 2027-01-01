import type { JobTypeName } from '../../../../shared/contract/handoff';

/** What she can ask Claude for, as in "Ask Claude for a lab". */
export const KIND_WORDS: Record<JobTypeName, string> = {
  'lab-draft': 'a lab',
  'rubric-draft': 'a rubric',
  'lesson-outline': 'a lesson outline',
  'slide-deck': 'slides',
  'question-set': 'questions',
};
