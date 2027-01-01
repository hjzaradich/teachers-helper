import { Link, useParams } from 'react-router';
import type { PlansInvoke } from '../../../../shared/contract/plans';
import { invoke } from '../../api';
import { useQuery } from '../../hooks/useQuery';
import { OutlineEditor } from './OutlineEditor';
import { PlanPage, PrintPlan, SavedPlan } from './SavedPlan';
import { useSavedPlan } from './useSavedPlan';

export function OutlinePage() {
  const { id = '' } = useParams();
  const outline = useQuery('outlines:get', { id }, ['lesson_outline', 'unit']);
  return (
    <PlanPage name="Lesson outline" error={outline.error}>
      {outline.data && <SavedOutline key={id} outline={outline.data} />}
    </PlanPage>
  );
}

function SavedOutline({ outline }: { outline: PlansInvoke['outlines:get'][1] }) {
  const { id, classMinutes } = outline;
  const editing = useSavedPlan('outlines', outline);
  const unit = editing.unitId === null ? '' : `&unit=${editing.unitId}`;
  return (
    <SavedPlan
      channels="outlines"
      plan={outline}
      editing={editing}
      uses="Printing and slides use"
      actions={
        <>
          <PrintPlan editing={editing} print={(to) => invoke('outlines:print', { id, to })} />
          <Link to={`/claude-drafts/ask/slide-deck?outline=${id}${unit}`}>Ask Claude for slides</Link>
        </>
      }
    >
      <OutlineEditor
        content={editing.content}
        input={{ classMinutes }}
        onChange={({ content }) => editing.change({ content })}
      />
    </SavedPlan>
  );
}
