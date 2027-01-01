import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { invoke } from '../api';
import { ActionLink } from '../components/ActionLink';
import { Banners } from '../components/Banners';
import { ErrorText } from '../components/ErrorText';
import { Field } from '../components/Field';
import { backupCopy, ChooseFolder, NO_BACKUPS_HERE, RestoreList, snapshotCopy } from '../components/RestoreList';
import { useAction } from '../hooks/useAction';
import { useQuery } from '../hooks/useQuery';
import { canUsePasscode, mismatchHelp } from '../new-passcode';

const WRONG_PASSCODE = 'That passcode is not right.';
const WRONG_RECOVERY_CODE = 'That recovery code is not right.';
const NEWER_VERSION =
  "This data was last opened by a newer version of Teacher's Helper. Install the newest version to open it.";

const DAMAGED = 'Your data file is damaged. Choose a copy to restore.';

/** What to say about an attempt that did not work. A damaged file has a screen of its own. */
function explain(reason: 'wrong-passcode' | 'newer-version', wrongSecret: string): string {
  return reason === 'wrong-passcode' ? wrongSecret : NEWER_VERSION;
}

interface FormProps {
  /** Called with the passcode that should open a copy of the data. */
  onDamaged(passcode: string): void;
}

export function Unlock() {
  const [withRecovery, setWithRecovery] = useState(false);
  const [damagedWith, setDamagedWith] = useState<string | null>(null);

  return (
    <>
      <Banners only="restore" />
      <main className="card">
        {damagedWith !== null ? (
          <Damaged
            passcode={damagedWith}
            onBack={() => setDamagedWith(null)}
            onStillLocked={() => {
              setDamagedWith(null);
              setWithRecovery(true);
            }}
          />
        ) : (
          <>
            <h1>Teacher's Helper is locked</h1>
            {withRecovery ? <RecoveryForm onDamaged={setDamagedWith} /> : <PasscodeForm onDamaged={setDamagedWith} />}
            <p>
              <ActionLink onClick={() => setWithRecovery(!withRecovery)}>
                {withRecovery ? 'Use my passcode' : 'Use my recovery code'}
              </ActionLink>
            </p>
          </>
        )}
      </main>
    </>
  );
}

interface DamagedProps {
  /** What she just typed. It is tried first on the copy she picks. */
  passcode: string;
  onBack(): void;
  /** A copy was put back with the recovery code, so it still needs a new passcode. */
  onStillLocked(): void;
}

function Damaged({ passcode, onBack, onStillLocked }: DamagedProps) {
  const [dir, setDir] = useState<string>();
  const snapshots = useQuery('vault:recoverOptions', undefined, []);
  const backups = useQuery('backup:list', { dir }, [], 'backup:changed');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const copies = [
    ...(snapshots.data ?? []).map(snapshotCopy),
    ...(backups.data ?? []).map((info) => backupCopy(info, dir, 'Backup')),
  ].sort((a, b) => Date.parse(b.madeAt) - Date.parse(a.madeAt));
  const answered = snapshots.data && backups.data;

  return (
    <>
      <h1 tabIndex={-1} ref={heading}>
        Teacher's Helper is locked
      </h1>
      <ErrorText text={DAMAGED} />
      <ErrorText text={snapshots.error ?? backups.error} />
      {answered && copies.length === 0 && <p>{NO_BACKUPS_HERE}</p>}
      <RestoreList copies={copies} passcode={passcode} onStillLocked={onStillLocked} />
      <ChooseFolder dir={dir} onChoose={setDir} />
      <p>
        <ActionLink onClick={onBack}>Go back</ActionLink>
      </p>
    </>
  );
}

function PasscodeForm({ onDamaged }: FormProps) {
  const [passcode, setPasscode] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const { error, run } = useAction();
  const errorId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await invoke('vault:unlock', { passcode });
      if (result.ok) return; // App then shows Today
      if (result.reason === 'corrupt') return onDamaged(passcode);
      field.current?.select(); // ready to be typed over
      return explain(result.reason, WRONG_PASSCODE);
    });
  };

  return (
    <form onSubmit={submit}>
      <Field
        label="Passcode"
        ref={field}
        value={passcode}
        onChange={setPasscode}
        errorId={error === WRONG_PASSCODE ? errorId : undefined}
        autoFocus
      />
      <ErrorText text={error} id={errorId} />
      <div className="actions">
        <button className="primary">Unlock</button>
      </div>
    </form>
  );
}

function RecoveryForm({ onDamaged }: FormProps) {
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [again, setAgain] = useState('');
  const { error, run } = useAction();
  const errorId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await invoke('vault:unlockWithRecovery', { recoveryCode, newPasscode });
      if (result.ok) return; // App then shows Today
      if (result.reason === 'corrupt') return onDamaged(newPasscode);
      return explain(result.reason, WRONG_RECOVERY_CODE);
    });
  };

  return (
    <form onSubmit={submit}>
      <Field
        label="Recovery code"
        type="text"
        className="code"
        value={recoveryCode}
        onChange={setRecoveryCode}
        errorId={error === WRONG_RECOVERY_CODE ? errorId : undefined}
        autoFocus
      />
      <Field label="New passcode" value={newPasscode} onChange={setNewPasscode} help="At least 6 characters." />
      <Field label="Type it again" value={again} onChange={setAgain} help={mismatchHelp(newPasscode, again)} />
      <ErrorText text={error} id={errorId} />
      <div className="actions">
        <button className="primary" disabled={!canUsePasscode(newPasscode, again)}>
          Set passcode and unlock
        </button>
      </div>
    </form>
  );
}
