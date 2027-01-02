// Slips and the scores file of a final class.
import { useId, useState } from 'react';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { savedText } from '../../saved-text';

interface Props {
  assignmentId: string;
  classId: string;
  /** Only for showing the buttons as off: the main process checks again. */
  final: boolean;
}

export function FinalOutput({ assignmentId, classId, final }: Props) {
  const [saved, setSaved] = useState('');
  const { error, run } = useAction();
  const why = useId();
  const of = { assignmentId, classId };

  const button = (text: string, make: () => Promise<{ savedAs: string | null }>) => (
    <button
      type="button"
      disabled={!final}
      aria-describedby={final ? undefined : why}
      onClick={() =>
        void run(async () => {
          setSaved('');
          const { savedAs } = await make();
          if (savedAs !== null) setSaved(savedText(savedAs));
        })
      }
    >
      {text}
    </button>
  );

  return (
    <div className="grade-output">
      <div className="grade-buttons">
        {button('Print slips', () => invoke('scores:printSlips', { ...of, to: 'printer' }))}
        {button('Save slips as PDF', () => invoke('scores:printSlips', { ...of, to: 'file' }))}
        {button('Save scores file', () => invoke('scores:exportCsv', of))}
      </div>
      {!final && (
        <p className="help" id={why}>
          Slips and the scores file can be made once this class is final.
        </p>
      )}
      <p className="help" role="status">
        {saved}
      </p>
      <ErrorText text={error} />
    </div>
  );
}
