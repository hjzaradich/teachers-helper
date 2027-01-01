import type { ComponentType } from 'react';
import type { Draft, JobTypeName } from '../../../../shared/contract/handoff';
import { OutlineEditor } from '../plans/OutlineEditor';
import { QuestionsEditor } from '../plans/QuestionsEditor';
import { SlidesEditor } from '../plans/SlidesEditor';
import { LabDraft } from './inbox/LabDraft';
import { RubricDraftView } from './inbox/RubricDraftView';

/** What of a draft can be edited. An edit may leave `content` unfit for its schema, so it is not trusted to fit. */
export type DraftEdit = Pick<Draft, 'content' | 'leftOut'>;

export interface DraftViewProps extends DraftEdit, Pick<Draft, 'input' | 'unitId' | 'becameId'> {
  /** Null if it is only to be read. */
  onChange: ((next: DraftEdit) => void) | null;
}

interface DraftView {
  View: ComponentType<DraftViewProps>;
  /** What the button says that approves it. */
  approveLabel: string;
  /** It cannot be approved before she has chosen a unit. */
  needsUnit: boolean;
}

/** How each kind of draft is shown on its page. */
export const DraftViews: Record<JobTypeName, DraftView> = {
  'lab-draft': { View: LabDraft, approveLabel: 'Add to the lab kit', needsUnit: false },
  'rubric-draft': { View: RubricDraftView, approveLabel: 'Add to my rubrics', needsUnit: false },
  'lesson-outline': { View: OutlineEditor, approveLabel: 'Approve', needsUnit: false },
  'question-set': { View: QuestionsEditor, approveLabel: 'Approve', needsUnit: false },
  'slide-deck': { View: SlidesEditor, approveLabel: 'Approve and make the PowerPoint file', needsUnit: true },
};
