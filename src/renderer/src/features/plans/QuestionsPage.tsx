import { useParams } from 'react-router';
import type { PlansInvoke } from '../../../../shared/contract/plans';
import { invoke } from '../../api';
import { useQuery } from '../../hooks/useQuery';
import { QuestionsEditor } from './QuestionsEditor';
import { PlanPage, PrintPlan, SavedPlan } from './SavedPlan';
import { useSavedPlan } from './useSavedPlan';

export function QuestionsPage() {
  const { id = '' } = useParams();
  const set = useQuery('questions:get', { id }, ['question_set', 'unit']);
  return (
    <PlanPage name="Question set" error={set.error}>
      {set.data && <SavedQuestions key={id} set={set.data} />}
    </PlanPage>
  );
}

function SavedQuestions({ set }: { set: PlansInvoke['questions:get'][1] }) {
  const { id } = set;
  const editing = useSavedPlan('questions', set);
  const print = (answers: boolean) => (to: 'printer' | 'file') => invoke('questions:print', { id, answers, to });
  return (
    <SavedPlan
      channels="questions"
      plan={set}
      editing={editing}
      uses="Printing uses"
      actions={
        <>
          <div className="plan-actions plan-copy">
            <PrintPlan what="with answers" editing={editing} print={print(true)} />
          </div>
          <div className="plan-actions plan-copy">
            <PrintPlan what="for students" editing={editing} print={print(false)} />
            <p className="help">The copy for students has no answers.</p>
          </div>
        </>
      }
    >
      <QuestionsEditor content={editing.content} onChange={({ content }) => editing.change({ content })} />
    </SavedPlan>
  );
}
