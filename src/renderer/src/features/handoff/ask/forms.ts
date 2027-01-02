import type { ComponentType } from 'react';
import type { JobTypeName } from '../../../../../shared/contract/handoff';
import { LabForm } from './LabForm';
import { OutlineForm } from './OutlineForm';
import { QuestionsForm } from './QuestionsForm';
import { RubricForm } from './RubricForm';
import { SlidesForm } from './SlidesForm';
import type { AskFormProps } from './useAskForm';

/** The form for each kind of draft, in the order they are offered. */
const FORMS: { [T in JobTypeName]: ComponentType<AskFormProps<T>> } = {
  'lab-draft': LabForm,
  'lesson-outline': OutlineForm,
  'slide-deck': SlidesForm,
  'question-set': QuestionsForm,
  'rubric-draft': RubricForm,
};

export const FORM_KINDS = Object.keys(FORMS) as JobTypeName[];

export const formFor = (type: JobTypeName) => FORMS[type] as ComponentType<AskFormProps>;
