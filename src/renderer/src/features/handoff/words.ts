import type { JobTypeName } from '../../../../shared/contract/handoff';

/** What she can ask Claude for, as in "Ask Claude for a lab". */
export const KIND_WORDS: Record<JobTypeName, string> = {
  'lab-draft': 'a lab',
  'rubric-draft': 'a rubric',
  'lesson-outline': 'a lesson outline',
  'slide-deck': 'slides',
  'question-set': 'questions',
};

/** About how many minutes Claude takes for one. */
export const KIND_MINUTES: Record<JobTypeName, number> = {
  'lab-draft': 10,
  'rubric-draft': 5,
  'lesson-outline': 5,
  'slide-deck': 5,
  'question-set': 5,
};
