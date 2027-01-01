import { useState } from 'react';
import type { LabContent } from '../../../../../shared/content-formats';
import type { InquiryLevel } from '../../../../../shared/contract/labs';
import { costText, periodsText } from '../../../../../shared/labs/words';
import { Field } from '../../../components/Field';
import { LabContents } from '../../labs/LabPage';
import type { DraftViewProps } from '../DraftViews';
import { titleIn } from './title';

/** Only its title can be changed here, so the rest is as it was when the main process checked it. */
export function LabDraft({ content, leftOut, onChange }: DraftViewProps) {
  const lab = content as LabContent;
  const [level, setLevel] = useState<InquiryLevel>('full');
  return (
    <div className="lab">
      {onChange && (
        <Field
          label="Title"
          type="text"
          spellCheck
          value={titleIn(content)}
          onChange={(title) => onChange({ content: { ...lab, title }, leftOut })}
        />
      )}
      <p className="lab-driving-question">{lab.drivingQuestion}</p>
      <p className="lab-written">{lab.summary}</p>
      <dl className="lab-facts">
        <div>
          <dt>Topic</dt>
          <dd>{lab.topic}</dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>{periodsText(lab.periods)}</dd>
        </div>
        <div>
          <dt>Students per group</dt>
          <dd>{lab.studentsPerGroup}</dd>
        </div>
        <div>
          <dt>Cost per group</dt>
          <dd>{costText(lab.costPerGroup)}</dd>
        </div>
      </dl>
      <LabContents content={lab} level={level} onLevel={setLevel} />
    </div>
  );
}
