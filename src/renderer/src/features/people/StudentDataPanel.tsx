import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { invoke, messageOf } from '../../api';
import { clearBanner, showBanner } from '../../components/Banners';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { useDeletionLeft } from './deletion-left';
import { useKeepTyping } from './useKeepTyping';
import './style.css';

const DELETE_ALL = 'Delete all student data';
const DELETED = 'All student data is deleted.';
const FINISH = 'Finish deleting';
const FINISHED = 'What was left is deleted.';
const WRONG_PASSCODE = 'That passcode is not right, so nothing was deleted.';
const BANNER = 'student-data';

// Stable, so that it takes the focus once, when it comes on the page.
const focus = (element: HTMLElement | null) => element?.focus();

export function StudentDataPanel() {
  const status = useQuery('practice:status', undefined, ['class', 'student', 'assignment']);
  const [asking, setAsking] = useState(false);
  const { error, run } = useAction();
  const removeButton = useRef<HTMLButtonElement>(null);
  const stay = useKeepTyping(removeButton);
  const remove = () =>
    run(async () => {
      setAsking(false);
      await invoke('practice:remove', undefined);
    });
  return (
    <section className="panel">
      <h2>Student data</h2>
      {status.data?.loaded === false && (
        <>
          <p className="help">The practice class is not loaded.</p>
          <button type="button" onClick={() => void run(() => invoke('practice:load', undefined))}>
            Load the practice class
          </button>
        </>
      )}
      {status.data?.loaded && (
        <button type="button" ref={removeButton} onClick={() => setAsking(true)}>
          Remove the practice class
        </button>
      )}
      {asking && (
        <Question
          text="Remove the practice class? Its made-up students go, with everything you added about them. Your own classes stay."
          yes="Remove it"
          no="Keep it"
          onYes={() => void remove()}
          onNo={() => {
            setAsking(false);
            stay.back();
          }}
        />
      )}
      <ErrorText text={error ?? status.error} />
      <DeleteAll />
    </section>
  );
}

type Step = 'closed' | 'cancelled' | 'deleting' | 'deleted' | 'finishing' | 'finished';

function DeleteAll() {
  const [step, setStep] = useState<Step>('closed');
  const { left, words } = useDeletionLeft();
  const { error, run } = useAction();
  const deleteButton = useRef<HTMLButtonElement>(null);
  // Back on the button that opened the form she cancelled.
  useEffect(() => {
    if (step === 'cancelled') deleteButton.current?.focus();
  }, [step]);
  const leave = () =>
    run(async () => {
      await invoke('students:leaveDeletion', undefined);
      deleteButton.current?.focus(); // the button that stays
    });
  const open = (next: Step) => () => {
    clearBanner(BANNER);
    setStep(next);
  };
  const cancel = () => setStep('cancelled');

  if (step === 'deleting') {
    return <DeleteAllForm owed={left} onDeleted={() => setStep('deleted')} onCancel={cancel} />;
  }
  if (step === 'finishing') return <FinishForm owed={left} onFinished={() => setStep('finished')} onCancel={cancel} />;
  return (
    <>
      <ErrorText text={words ?? null} />
      <ErrorText text={error} />
      {left && (
        <div className="actions">
          <button type="button" onClick={open('finishing')}>
            {FINISH}
          </button>
          <button type="button" onClick={() => void leave()}>
            Leave them
          </button>
        </div>
      )}
      <div className="actions">
        <button type="button" ref={deleteButton} onClick={open('deleting')}>
          {DELETE_ALL}
        </button>
      </div>
      {(step === 'deleted' || step === 'finished') && (
        <p className="changed" role="status" tabIndex={-1} ref={focus}>
          {step === 'deleted' ? DELETED : FINISHED}
        </p>
      )}
    </>
  );
}

interface DeleteAllFormProps {
  /** What an earlier deletion left. Old backups to delete start the box ticked. */
  owed: 'backups' | 'copies' | null;
  onDeleted(): void;
  onCancel(): void;
}

function DeleteAllForm({ owed, onDeleted, onCancel }: DeleteAllFormProps) {
  const [backupsToo, setBackupsToo] = useState(owed === 'backups');
  return (
    <PasscodeForm
      title={DELETE_ALL}
      submitLabel="Delete all student data for good"
      done={DELETED}
      send={(passcode) => invoke('students:deleteAll', { passcode, backupsToo })}
      onDone={onDeleted}
      onCancel={onCancel}
    >
      {owed && (
        <p>
          This deletes every student, also those you added since the deletion that has not finished. To delete only what
          that one left, press Cancel and then {FINISH}.
        </p>
      )}
      <p>
        This deletes, for good: every student, with their notes, scores, family contacts, work samples and conference
        sheets, and the tasks about a student. What you have half typed about students goes too, and no assignment stays
        marked Final.
      </p>
      <p>
        These stay: your classes, without students; your assignments and their rubrics; teaching materials; labs; lesson
        outlines and questions; your requests to Claude and its drafts; tags; the comment bank; and tasks that are not
        linked to a student. A name that you typed in any of these stays too, so look through them.
      </p>
      <p>
        The copies of your data that this app keeps on this Mac are deleted too, such as the one from before a restore.
        One new recovery copy is made, without students. You cannot go back to those days after that.
      </p>
      <p>Backups made before today still hold this data.</p>
      <label className="check">
        <input type="checkbox" checked={backupsToo} onChange={(event) => setBackupsToo(event.target.checked)} />
        Delete those backups too
      </label>
      <p className="help">
        Backups made earlier today hold it as well. With the box ticked, a new backup is made, and then all the others in
        your backup folder are deleted. Copies of backups that you keep somewhere else are yours to delete, and so are
        exports and PDFs that you saved yourself.
      </p>
    </PasscodeForm>
  );
}

interface FinishFormProps {
  /** What the deletion left. */
  owed: 'backups' | 'copies' | null;
  onFinished(): void;
  onCancel(): void;
}

function FinishForm({ owed, onFinished, onCancel }: FinishFormProps) {
  // As it was when the form opened: nothing is owed, as far as the screen knows, while it runs.
  const [backups] = useState(owed === 'backups');
  return (
    <PasscodeForm
      title={FINISH}
      submitLabel={FINISH}
      done={FINISHED}
      send={(passcode) => invoke('students:finishDeletion', { passcode })}
      onDone={onFinished}
      onCancel={onCancel}
    >
      <p>
        This deletes only what the deletion that has not finished left behind. No student you have now is deleted, and no
        work sample of theirs.
      </p>
      <p>The older copies of your data on this Mac go too, also those made since.</p>
      {backups && (
        <p>
          A new backup is made, and then the backups made before the deletion are deleted. Those made since stay. If the
          app cannot tell when one was made, it keeps it and says so.
        </p>
      )}
    </PasscodeForm>
  );
}

interface PasscodeFormProps {
  title: string;
  submitLabel: string;
  /** What to say once it has worked. */
  done: string;
  send(passcode: string): Promise<{ ok: boolean }>;
  onDone(): void;
  onCancel(): void;
  children: ReactNode;
}

function PasscodeForm({ title, submitLabel, done, send, onDone, onCancel, children }: PasscodeFormProps) {
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const { error, run } = useAction();
  const headingId = useId();
  const errorId = useId();
  // A lock takes this off the page while it still waits. What she must know then goes to a banner.
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => void (onPage.current = false);
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      setBusy(true);
      try {
        const { ok } = await send(passcode);
        if (!onPage.current) showBanner(BANNER, ok ? done : WRONG_PASSCODE);
        else if (!ok) return WRONG_PASSCODE;
        else onDone();
      } catch (thrown) {
        if (!onPage.current) showBanner(BANNER, messageOf(thrown));
        throw thrown;
      } finally {
        setBusy(false);
      }
    });
  };
  const cancel = () => {
    if (!busy) onCancel();
  };

  return (
    <form className="narrow-form" aria-labelledby={headingId} onSubmit={submit} onKeyDown={onEscape(cancel)}>
      <h3 id={headingId}>{title}</h3>
      {children}
      <Field
        label="Your passcode"
        value={passcode}
        onChange={setPasscode}
        errorId={error === WRONG_PASSCODE ? errorId : undefined}
        autoFocus
      />
      <ErrorText text={error} id={errorId} />
      <p role="status">{busy && 'Deleting. This can take up to a minute.'}</p>
      <div className="actions">
        <button type="button" disabled={busy} onClick={cancel}>
          Cancel
        </button>
        <button type="submit" disabled={busy || !passcode}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
