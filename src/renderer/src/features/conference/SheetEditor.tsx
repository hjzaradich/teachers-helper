import { useRef, useState } from 'react';
import type { SheetContent } from '../../../../shared/conference/draft';
import type { ConferenceSheet } from '../../../../shared/contract/conference';
import type { Sample } from '../../../../shared/contract/samples';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useAutoSave } from '../../hooks/useAutoSave';
import { SheetOutput } from './SheetOutput';
import { SheetSamples } from './SheetSamples';
import { SheetScores } from './SheetScores';
import { Goal, Strengths } from './SheetWords';

interface Props {
  /** What the fields start with. Another one needs another editor. */
  opened: ConferenceSheet;
  /** The sheet as it is stored now. */
  stored: ConferenceSheet;
  samples: Sample[];
  /** There is a new sheet in its place, and whatever is in the fields is out of date. */
  onReplaced(next: ConferenceSheet): void;
}

/** One sheet, saved as she changes it. */
export function SheetEditor({ opened, stored, samples, onReplaced }: Props) {
  const { student, available } = opened;
  const studentId = student.id;
  const [asking, setAsking] = useState(false);
  /** It was approved, and then she changed it. */
  const [lost, setLost] = useState(false);
  const { error, run } = useAction();
  const startAgain = useRef<HTMLButtonElement>(null);

  // A save that was still waiting when the sheet was replaced must not put the old one back.
  const replaced = useRef(false);
  const save = async (json: string) => {
    if (!replaced.current) await invoke('conference:save', { studentId, content: JSON.parse(json) as SheetContent });
  };
  const field = useAutoSave({ value: JSON.stringify(opened.content), save, target: studentId });
  const content = JSON.parse(field.text) as SheetContent;
  const isSaved = field.text === JSON.stringify(stored.content);
  const approved = stored.approvedAt !== null && isSaved;

  const change = (next: Partial<SheetContent>) => {
    if (approved) setLost(true);
    field.setText(JSON.stringify({ ...content, ...next }));
  };
  /** So that what is done next is done to what she sees. */
  const saveFirst = async () => {
    if (!isSaved) await save(field.text);
  };
  const replace = (next: ConferenceSheet) => {
    replaced.current = true;
    onReplaced(next);
  };

  const approve = () =>
    run(async () => {
      await saveFirst();
      await invoke('conference:setApproved', { studentId, approved: true });
      setLost(false);
    });
  const refresh = () =>
    run(async () => {
      await saveFirst();
      replace(await invoke('conference:refresh', { studentId }));
    });
  const draftAnew = () =>
    run(async () => {
      setAsking(false);
      replace(await invoke('conference:draft', { studentId, replace: true }));
    });

  return (
    <div className="conf-editor">
      {stored.outdated && (
        <div className="conf-notice">
          <p>Scores have changed since you wrote this.</p>
          <button type="button" onClick={() => void refresh()}>
            Bring in the new scores
          </button>
        </div>
      )}
      <Strengths lines={content.strengths} onChange={(strengths) => change({ strengths })} />
      <SheetScores available={available} content={content} onChange={change} />
      <SheetSamples samples={samples} chosen={content.sampleIds} onChange={(sampleIds) => change({ sampleIds })} />
      <Goal goal={content.goal} onChange={(goal) => change({ goal })} />
      <div className="conf-bar">
        <p role="status">
          {approved
            ? '✓ Approved. It can be printed.'
            : lost
              ? 'You changed this sheet, so it is not approved any more.'
              : 'This is a draft.'}
        </p>
        <ErrorText text={error ?? field.error} />
        {asking && (
          <Question
            text="Start again? The sheet is drafted anew from your notes and final scores, and what you wrote on it is lost."
            yes="Start again"
            no="Keep this one"
            onYes={() => void draftAnew()}
            onNo={() => {
              setAsking(false);
              startAgain.current?.focus();
            }}
          />
        )}
        <div className="conf-buttons">
          {/* Not "disabled" once it is, which would take the focus away. */}
          <button type="button" className="primary" aria-disabled={approved} onClick={() => !approved && void approve()}>
            Approve
          </button>
          <SheetOutput
            studentIds={[studentId]}
            labels={{ print: 'Print', save: 'Save as PDF' }}
            notYet={approved ? null : 'It can be printed once you approve it.'}
          />
          <button type="button" ref={startAgain} className="conf-again" onClick={() => setAsking(true)}>
            Start again
          </button>
        </div>
      </div>
    </div>
  );
}
