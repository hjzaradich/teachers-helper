import { useState } from 'react';
import type { LabContent } from '../../../../../shared/content-formats';
import type { InquiryLevel } from '../../../../../shared/contract/labs';
import type { DraftViewProps } from '../DraftViews';
import { LabContents } from '../../labs/LabPage';

/** Only to be read, so it is as it was when the main process checked it. A lab is changed in the lab kit. */
export function LabDraft({ content }: DraftViewProps) {
  const lab = content as LabContent;
  const [level, setLevel] = useState<InquiryLevel>('full');
  return (
    <div className="lab">
      <p className="lab-driving-question">{lab.drivingQuestion}</p>
      <p className="lab-written">{lab.summary}</p>
      <LabContents content={lab} level={level} onLevel={setLevel} />
    </div>
  );
}
