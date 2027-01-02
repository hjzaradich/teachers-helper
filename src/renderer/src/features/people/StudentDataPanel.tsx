import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { invoke, messageOf } from '../../api';
import { clearBanner, showBanner } from '../../components/Banners';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { useDeletionLeft } from './deletion-left';
import './style.css';

const DELETE_ALL = 'Delete all student data';
const DELETED = 'All student data is deleted.';
const WRONG_PASSCODE = 'That passcode is not right, so nothing was deleted.';
const BANNER = 'student-data';

// Stable, so that it takes the focus once, when it comes on the page.
const focus = (element: HTMLElement | null) => element?.focus();

export function StudentDataPanel() {
  const status = useQuery('practice:status', undefined, ['class', 'student', 'assignment']);
  const [asking, setAsking] = useState(false);
  const { error, run } = useAction();
  const remove = () =>
    run(async () => {
      setAsking(false);
      await invoke('practice:remove', undefined);
    });
  return (
    <section className="panel">
      <h2>Student data</h2>
      {status.data?.loaded === false && <p className="help">The practice class is not loaded.</p>}
      {status.data?.loaded && (
        <button type="button" onClick={() => setAsking(true)}>
          Remove the practice class
        </button>
      )}
      {asking && (
        <Question
          text="Remove the practice class? Its made-up students go, with everything you added about them. Your own classes stay."
          yes="Remove it"
          no="Keep it"
          onYes={() => void remove()}
          onNo={() => setAsking(false)}
        />
      )}
      <ErrorText text={error ?? status.error} />
      <DeleteAll />
    </section>
  );
}

function DeleteAll() {
  const [step, setStep] = useState<'closed' | 'cancelled' | 'asking' | 'deleted'>('closed');
  const { left, words } = useDeletionLeft();
  if (step === 'asking') {
    return (
      <DeleteAllForm
        backupsOwed={left === 'backups'}
        onDeleted={() => setStep('deleted')}
        onCancel={() => setStep('cancelled')}
      />
    );
  }
  return (
    <>
      <ErrorText text={words ?? null} />
      <div className="actions">
        <button
          type="button"
          ref={step === 'cancelled' ? focus : undefined}
          onClick={() => {
            clearBanner(BANNER);
            setStep('asking');
          }}
        >
          {DELETE_ALL}
        </button>
      </div>
      {step === 'deleted' && (
        <p className="changed" role="status" tabIndex={-1} ref={focus}>
          {DELETED}
        </p>
      )}
    </>
  );
}

interface DeleteAllFormProps {
  /** An earlier deletion left old backups to delete, so the box starts ticked. */
  backupsOwed: boolean;
  onDeleted(): void;
  onCancel(): void;
}

function DeleteAllForm({ backupsOwed, onDeleted, onCancel }: DeleteAllFormProps) {
  const [passcode, setPasscode] = useState('');
  const [backupsToo, setBackupsToo] = useState(backupsOwed);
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
        const { ok } = await invoke('students:deleteAll', { passcode, backupsToo });
        if (!onPage.current) showBanner(BANNER, ok ? DELETED : WRONG_PASSCODE);
        else if (!ok) return WRONG_PASSCODE;
        else onDeleted();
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
      <h3 id={headingId}>{DELETE_ALL}</h3>
      <p>
        This deletes, for good: every student, with their notes, scores, family contacts, work samples and conference
        sheets, and the tasks about a student. What you have half typed about students goes too, and no assignment stays
        marked Final.
      </p>
      <p>
        These stay: your classes, without students; your assignments and their rubrics; teaching materials; labs; tags;
        and the comment bank.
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
          Delete all student data for good
        </button>
      </div>
    </form>
  );
}
