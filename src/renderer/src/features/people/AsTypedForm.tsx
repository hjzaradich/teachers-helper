import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useAutoSave } from '../../hooks/useAutoSave';
import { onEscape } from '../../on-escape';

interface AsTyped<T> {
  /** What is there when the form opens. */
  opened: T;
  /** What the fields belong to, such as a student's id. */
  target: string;
  /** Saves what is typed, and refuses in words. `opened` stands in for what may not be left empty. */
  send(typed: T, opened: T): Promise<unknown>;
  /** For a save while she is still typing, where that has to differ. */
  autoSend?: AsTyped<T>['send'];
  onDone(): void;
}

/**
 * Fields that change something that is there, and are saved as she types. Cancel puts back what was
 * there when the form opened, which Done does not.
 */
export function useAsTyped<T extends object>({ opened: now, target, send, autoSend = send, onDone }: AsTyped<T>) {
  const [opened] = useState(now);
  const field = useAutoSave({
    value: JSON.stringify(opened),
    target,
    save: (json) => autoSend(JSON.parse(json) as T, opened),
  });
  const typed = JSON.parse(field.text) as T;
  const { error, run } = useAction();
  // What Done or Cancel last sent, so that a refusal is shown only while those words are there.
  const [sent, setSent] = useState('');

  const saveAndClose = (what: T) =>
    void run(async () => {
      setSent(JSON.stringify(what));
      await send(what, opened);
      onDone();
    });

  return {
    typed,
    error: (sent === field.text ? error : null) ?? field.error,
    change: (next: Partial<T>) => field.setText(JSON.stringify({ ...typed, ...next })),
    isChanged: field.text !== JSON.stringify(opened),
    done: () => saveAndClose(typed),
    close: onDone,
    putBack: () => {
      field.setText(JSON.stringify(opened)); // takes the place of whatever still waits to be saved
      saveAndClose(opened);
    },
  };
}

interface AsTypedFormProps {
  /** What useAsTyped returns, of which the form around the fields needs only this. */
  form: Pick<ReturnType<typeof useAsTyped>, 'error' | 'isChanged' | 'done' | 'close' | 'putBack'>;
  className: string;
  label?: string;
  children: ReactNode;
}

/** The form around such fields. Escape does what Cancel does, which asks first if something was changed. */
export function AsTypedForm({ form, className, label, children }: AsTypedFormProps) {
  const [asking, setAsking] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const lastField = useRef<HTMLElement>(null);
  const cancel = () => (form.isChanged ? setAsking(true) : form.close());
  const keepTyping = () => {
    setAsking(false);
    (lastField.current ?? cancelButton.current)?.focus();
  };

  return (
    <form
      className={className}
      aria-label={label}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        form.done();
      }}
      onKeyDown={onEscape(cancel)}
      onFocus={({ target }) => {
        if (target.matches('input, textarea, select')) lastField.current = target;
      }}
      noValidate
    >
      {children}
      <ErrorText text={form.error} />
      {asking && (
        <Question
          text="Discard your changes? What was there before comes back."
          yes="Discard changes"
          no="Keep typing"
          onYes={() => {
            setAsking(false);
            form.putBack();
          }}
          onNo={keepTyping}
        />
      )}
      <div className="actions">
        <button type="button" ref={cancelButton} onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Done
        </button>
      </div>
    </form>
  );
}

export function EmptyName({ name }: { name: string }) {
  return (
    !name.trim() && (
      <p className="help" role="status">
        Type a name. An empty name is not saved.
      </p>
    )
  );
}
