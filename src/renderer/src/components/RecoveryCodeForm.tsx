import { useState, type FormEvent, type ReactNode } from 'react';
import { invoke } from '../api';
import { focusHeading } from '../focus-heading';
import { useAction } from '../hooks/useAction';
import { ErrorText } from './ErrorText';

interface RecoveryCodeFormProps {
  title: string;
  /** Under which headings the form stands. */
  level: 'h1' | 'h3';
  recoveryCode: string;
  doneLabel: string;
  /** Returns a sentence if it did not work. */
  onDone(): Promise<string | void>;
  /** Said while `onDone` runs, if that can take a while. */
  busyText?: string;
  /** With this there is a Cancel button. */
  onCancel?(): void;
  /** More to say on the screen, but not on paper. */
  children?: ReactNode;
}

// In Settings the tick box and Finish would otherwise start below the edge of the window.
const showAll = (form: HTMLFormElement | null) => form?.scrollIntoView({ block: 'nearest' });

/** On paper, so that an old sheet and a new one can be told apart. */
const longDate = () => new Date().toLocaleDateString('en-US', { dateStyle: 'long' });

/** Shows a code once, and goes on only when she says that she has kept it. Print prints nothing else. */
export function RecoveryCodeForm(props: RecoveryCodeFormProps) {
  const { title, level: Heading, recoveryCode, doneLabel, busyText, onDone, onCancel, children } = props;
  const [kept, setKept] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const next = useAction();
  const print = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void next.run(async () => {
      setFinishing(true);
      try {
        return await onDone();
      } finally {
        setFinishing(false);
      }
    });
  };

  return (
    <form className="code-page" ref={showAll} onSubmit={submit}>
      <p className="print-only">Teacher's Helper, {longDate()}</p>
      <Heading tabIndex={-1} ref={focusHeading}>
        {title}
      </Heading>
      <p className="code recovery-code" data-testid="recovery-code">
        {recoveryCode}
      </p>
      <p>If you forget your passcode, this code is the only way back to your data. Nobody else has it.</p>
      <div className="no-print">
        {children}
        <button type="button" onClick={() => void print.run(() => invoke('print:window', undefined))}>
          Print
        </button>
        <ErrorText text={print.error} />
        <label className="check">
          <input type="checkbox" checked={kept} onChange={(event) => setKept(event.target.checked)} />I have printed or
          written down this code
        </label>
        <ErrorText text={next.error} />
        {/* The empty element stays, so that a screen reader announces what is put in it. */}
        {busyText && <div role="status">{finishing && <p>{busyText}</p>}</div>}
        <div className="actions">
          {/* Not while it is being saved: it could no longer be taken back. */}
          {onCancel && (
            <button type="button" disabled={finishing} onClick={onCancel}>
              Cancel
            </button>
          )}
          <button className="primary" disabled={!kept || (finishing && busyText !== undefined)}>
            {doneLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
