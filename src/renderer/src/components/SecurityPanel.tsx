import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isLongEnough } from '../../../shared/passcode';
import { invoke, messageOf } from '../api';
import { useAction } from '../hooks/useAction';
import { useSettings } from '../hooks/useSettings';
import { mismatchHelp } from '../new-passcode';
import { onEscape } from '../on-escape';
import { clearBanner, KEYS_CHANGED, showBanner } from './Banners';
import { ErrorText } from './ErrorText';
import { Field } from './Field';
import { RecoveryCodeForm } from './RecoveryCodeForm';

const WRONG_PASSCODE = 'That passcode is not right.';
const KEYS_PASSCODE_CHANGED = 'Your passcode has changed, so nothing else was changed. Cancel and start again.';
const PASSCODE_CHANGED = 'Your passcode has changed, so this code was not saved. Cancel and start again.';
const TOO_SHORT = 'At least 6 characters.';
const SAME_PASSCODE = 'That is the passcode you have now. Choose another one.';
const MAY_KNOW = 'Someone may know my passcode';

export function SecurityPanel() {
  const headingId = useId();
  // One at a time: each shows a recovery code, and only one may be on the printed page.
  const [open, setOpen] = useState<'code' | 'keys' | null>(null);
  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Security</h2>
      <IdleMinutes />
      <ChangePasscode />
      <NewRecoveryCode blocked={open === 'keys'} onOpen={(isOpen) => setOpen(isOpen ? 'code' : null)} />
      <NewKeys blocked={open === 'code'} onOpen={(isOpen) => setOpen(isOpen ? 'keys' : null)} />
    </section>
  );
}

/** Saved on Enter and on leaving the field. The main process keeps it within its limits. */
function IdleMinutes() {
  const { settings, error: loadError, update } = useSettings();
  const { error, run } = useAction();
  // What she is typing. Null shows what is stored.
  const [typed, setTyped] = useState<string | null>(null);
  const errorId = useId();

  const save = () => {
    if (typed === null) return;
    const minutes = Number(typed);
    if (typed.trim() === '' || !Number.isFinite(minutes)) return setTyped(null);
    void run(async () => {
      try {
        await update({ autoLockMinutes: minutes });
      } finally {
        setTyped((since) => (since === typed ? null : since));
      }
    });
  };

  if (!settings) return <ErrorText text={loadError} />;
  return (
    <div className="narrow-form">
      <Field
        label="Lock after idle minutes"
        type="number"
        min={5}
        max={60}
        value={typed ?? String(settings.autoLockMinutes)}
        onChange={setTyped}
        onBlur={save}
        onKeyDown={(event) => event.key === 'Enter' && save()}
        errorId={error ? errorId : undefined}
      />
      <ErrorText text={error} id={errorId} />
    </div>
  );
}

const EMPTY = { current: '', next: '', again: '' };

function ChangePasscode() {
  const [typed, setTyped] = useState(EMPTY);
  const [changed, setChanged] = useState(false);
  const [changing, setChanging] = useState(false);
  const { error, run } = useAction();
  const errorId = useId();
  const { current, next, again } = typed;

  const type = (field: keyof typeof EMPTY) => (value: string) => {
    setChanged(false);
    setTyped((before) => ({ ...before, [field]: value }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      setChanged(false);
      if (!isLongEnough(next)) return TOO_SHORT;
      setChanging(true);
      try {
        if (!(await invoke('vault:changePasscode', { current, next })).ok) return WRONG_PASSCODE;
        setTyped(EMPTY);
        setChanged(true);
      } finally {
        setChanging(false);
      }
    });
  };

  return (
    <form className="narrow-form" onSubmit={submit}>
      <Field
        label="Current passcode"
        value={current}
        onChange={type('current')}
        errorId={error === WRONG_PASSCODE ? errorId : undefined}
      />
      <Field
        label="New passcode"
        value={next}
        onChange={type('next')}
        errorId={error === TOO_SHORT ? errorId : undefined}
      />
      <Field label="Type it again" value={again} onChange={type('again')} help={mismatchHelp(next, again)} />
      <ErrorText text={error} id={errorId} />
      <button disabled={changing || again !== next}>Change passcode</button>
      {/* The empty element stays, so that a screen reader announces what is put in it. */}
      <div role="status">{changed && <p className="changed">Passcode changed.</p>}</div>
      <p className="help">
        Earlier backups still open with the passcode or recovery code they were made with.
        If someone else may know your passcode or code, use "{MAY_KNOW}" below instead.
      </p>
    </form>
  );
}

interface FlowProps {
  /** True while the other one is open. */
  blocked: boolean;
  onOpen(isOpen: boolean): void;
}

/** `cameBack` is false until she has been through the steps once. */
type NewCodeStep =
  | { name: 'closed'; cameBack: boolean; saved: boolean }
  | { name: 'passcode' }
  | { name: 'code'; passcode: string; recoveryCode: string };

/** Nothing is saved until Finish, so cancelling, leaving the screen or a lock keeps the old code. */
function NewRecoveryCode({ blocked, onOpen }: FlowProps) {
  const [step, setStep] = useState<NewCodeStep>({ name: 'closed', cameBack: false, saved: false });
  const close = (saved: boolean) => {
    setStep({ name: 'closed', cameBack: true, saved });
    onOpen(false);
  };

  return (
    <div className="new-recovery-code">
      {step.name === 'closed' && (
        // Takes the focus back, which would be lost with the form that had it.
        <button
          type="button"
          autoFocus={step.cameBack}
          disabled={blocked}
          onClick={() => {
            setStep({ name: 'passcode' });
            onOpen(true);
          }}
        >
          Make a new recovery code
        </button>
      )}
      {step.name === 'passcode' && (
        <AskPasscode
          onRight={async (passcode) => {
            const { recoveryCode } = await invoke('vault:newRecoveryCode', undefined);
            // She can have cancelled while the passcode was checked.
            setStep((now) => (now.name === 'passcode' ? { name: 'code', passcode, recoveryCode } : now));
          }}
          onCancel={() => close(false)}
        />
      )}
      {step.name === 'code' && (
        <RecoveryCodeForm
          title="Your new recovery code"
          level="h3"
          recoveryCode={step.recoveryCode}
          doneLabel="Finish"
          onDone={async () => {
            const { passcode, recoveryCode } = step;
            // It was right a moment ago, but the form above can change it in the meantime.
            if (!(await invoke('vault:changeRecoveryCode', { passcode, recoveryCode })).ok) return PASSCODE_CHANGED;
            clearBanner('recovery');
            close(true);
          }}
          onCancel={() => close(false)}
        >
          <p>
            Keep your old code until you see "New recovery code saved." After that it no longer works here, but backups
            you already have still need it, or the passcode you had then.
          </p>
        </RecoveryCodeForm>
      )}
      <div role="status">
        {step.name === 'closed' && step.saved && <p className="changed">New recovery code saved.</p>}
      </div>
    </div>
  );
}

interface KeysRequest {
  current: string;
  next: string;
  deleteOldBackups: boolean;
}

type NewKeysStep =
  | { name: 'closed'; cameBack: boolean; done: boolean; note?: string }
  | { name: 'passcodes' }
  | { name: 'code'; request: KeysRequest; recoveryCode: string };

/** For when someone may know her passcode. As with a new code, nothing is changed until Finish. */
function NewKeys({ blocked, onOpen }: FlowProps) {
  const [step, setStep] = useState<NewKeysStep>({ name: 'closed', cameBack: false, done: false });
  // A lock takes this off the page while it still waits. What she must know then goes to a banner.
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => void (onPage.current = false);
  }, []);
  const close = (done: boolean, note?: string) => {
    setStep({ name: 'closed', cameBack: true, done, note });
    onOpen(false);
  };

  return (
    <div className="new-recovery-code">
      {step.name === 'closed' && (
        <button
          type="button"
          autoFocus={step.cameBack}
          disabled={blocked}
          onClick={() => {
            setStep({ name: 'passcodes' });
            onOpen(true);
          }}
        >
          {MAY_KNOW}
        </button>
      )}
      {step.name === 'passcodes' && (
        <AskNewPasscode
          onRight={async (request) => {
            const { recoveryCode } = await invoke('vault:newRecoveryCode', undefined);
            setStep((now) => (now.name === 'passcodes' ? { name: 'code', request, recoveryCode } : now));
          }}
          onCancel={() => close(false)}
        />
      )}
      {step.name === 'code' && (
        <RecoveryCodeForm
          title="Your new recovery code"
          level="h3"
          recoveryCode={step.recoveryCode}
          doneLabel="Finish"
          busyText="Saving, and making a new backup. This can take up to a minute."
          onDone={async () => {
            const { request, recoveryCode } = step;
            try {
              const { ok, backupNote } = await invoke('vault:renewKeys', { ...request, recoveryCode });
              if (!ok) return KEYS_PASSCODE_CHANGED;
              clearBanner('recovery');
              if (!onPage.current) {
                if (backupNote) showBanner('keys-backups', backupNote);
                return;
              }
              clearBanner('keys'); // said here instead
              close(true, backupNote);
            } catch (thrown) {
              if (!onPage.current) showBanner('keys', messageOf(thrown));
              throw thrown;
            }
          }}
          onCancel={() => close(false)}
        >
          <p>
            Keep your old code until you see "Your new passcode and code are saved." After that, your old passcode and old code no
            longer work here. They still open the backups made before, if you keep those.
          </p>
        </RecoveryCodeForm>
      )}
      <div role="status">
        {step.name === 'closed' && step.done && (
          <p className="changed">{KEYS_CHANGED}</p>
        )}
      </div>
      <ErrorText text={step.name === 'closed' ? (step.note ?? null) : null} />
    </div>
  );
}

function AskNewPasscode({ onRight, onCancel }: { onRight(request: KeysRequest): Promise<void>; onCancel(): void }) {
  const [typed, setTyped] = useState(EMPTY);
  const [deleteOldBackups, setDeleteOldBackups] = useState(false);
  const { error, run } = useAction();
  const headingId = useId();
  const errorId = useId();
  const { current, next, again } = typed;
  const type = (field: keyof typeof EMPTY) => (value: string) => setTyped((before) => ({ ...before, [field]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (!isLongEnough(next)) return TOO_SHORT;
      if (!(await invoke('vault:checkPasscode', { passcode: current })).ok) return WRONG_PASSCODE;
      if (next === current) return SAME_PASSCODE;
      await onRight({ current, next, deleteOldBackups });
    });
  };

  return (
    <form className="narrow-form" aria-labelledby={headingId} onSubmit={submit}>
      <h3 id={headingId}>{MAY_KNOW}</h3>
      <p>
        You choose a new passcode and get a new recovery code. Nothing you save after that can be opened with the old
        ones, not even by someone who has an old backup.
      </p>
      <Field
        label="Current passcode"
        value={current}
        onChange={type('current')}
        errorId={error === WRONG_PASSCODE ? errorId : undefined}
        autoFocus
      />
      <Field
        label="New passcode"
        value={next}
        onChange={type('next')}
        errorId={error === TOO_SHORT || error === SAME_PASSCODE ? errorId : undefined}
      />
      <Field label="Type it again" value={again} onChange={type('again')} help={mismatchHelp(next, again)} />
      <p>
        Backups made before still open with the old passcode, and restoring one brings the old passcode back. A new backup
        is made in any case.
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={deleteOldBackups}
          onChange={(event) => setDeleteOldBackups(event.target.checked)}
        />
        Delete those backups too
      </label>
      <p className="help">
        This also deletes the older copies that the app keeps on this Mac, such as the one from before a restore. You
        cannot go back to those days after that.
      </p>
      <ErrorText text={error} id={errorId} />
      <div className="actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" disabled={again !== next}>
          Continue
        </button>
      </div>
    </form>
  );
}

function AskPasscode({ onRight, onCancel }: { onRight(passcode: string): Promise<void>; onCancel(): void }) {
  const [passcode, setPasscode] = useState('');
  const { error, run } = useAction();
  const errorId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (!(await invoke('vault:checkPasscode', { passcode })).ok) return WRONG_PASSCODE;
      await onRight(passcode);
    });
  };

  return (
    <form className="narrow-form" onSubmit={submit} onKeyDown={onEscape(onCancel)}>
      <Field
        label="Your passcode"
        value={passcode}
        onChange={setPasscode}
        errorId={error === WRONG_PASSCODE ? errorId : undefined}
        autoFocus
      />
      <ErrorText text={error} id={errorId} />
      <div className="actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary">Continue</button>
      </div>
    </form>
  );
}
