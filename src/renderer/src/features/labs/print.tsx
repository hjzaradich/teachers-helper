import { useState } from 'react';
import type { Lab, LabsInvoke } from '../../../../shared/contract/labs';
import { SAFETY_STEPS } from '../../../../shared/labs/words';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { savedText } from '../../saved-text';

type PrintRequest = LabsInvoke['labs:print'][0];

/** Only for showing buttons as off: the main process checks again before it prints. */
export const isPrintable = (lab: Lab): boolean => lab.verified && SAFETY_STEPS.every((step) => lab.safety[step]);

interface PrintButtonsProps {
  /** What is printed, as in "handout". */
  what: string;
  /** What else a screen reader needs to tell it from others, to follow the name. */
  about?: string;
  ask(to: PrintRequest['to']): PrintRequest;
  /** While it cannot be printed, the id of the text that says why. */
  notYet?: string;
}

export function PrintButtons({ what, about = '', ask, notYet }: PrintButtonsProps) {
  const [saved, setSaved] = useState('');
  const { error, run } = useAction();

  const print = (to: PrintRequest['to']) =>
    run(async () => {
      setSaved('');
      const { savedAs } = await invoke('labs:print', ask(to));
      if (savedAs !== null) setSaved(savedText(savedAs));
    });
  const button = (text: string, to: PrintRequest['to']) => (
    <button
      type="button"
      aria-label={about && text + about}
      aria-describedby={notYet}
      disabled={notYet !== undefined}
      onClick={() => void print(to)}
    >
      {text}
    </button>
  );

  return (
    <div className="lab-print-buttons">
      <div className="lab-buttons">
        {button(`Print ${what}`, 'printer')}
        {button(`Save ${what} as PDF`, 'file')}
      </div>
      <p className="help" role="status">
        {saved}
      </p>
      <ErrorText text={error} />
    </div>
  );
}
