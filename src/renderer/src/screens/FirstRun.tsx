import { useState, type FormEvent } from 'react';
import type { Settings } from '../../../shared/types';
import { invoke } from '../api';
import { ErrorText } from '../components/ErrorText';
import { Field } from '../components/Field';
import { useAction } from '../hooks/useAction';
import { canUsePasscode, mismatchHelp } from '../new-passcode';

type Folders = Pick<Settings, 'libraryDir' | 'backupDir' | 'handoffDir'>;

const FOLDER_ROWS: { key: keyof Folders; label: string }[] = [
  { key: 'libraryDir', label: 'Teaching library' },
  { key: 'backupDir', label: 'Backups' },
  { key: 'handoffDir', label: 'Claude hand-off' },
];

// Steps after the first have no text field to start in. Focus goes to the heading, so that a
// screen reader reads the new step and Tab starts at its top.
const focusHeading = (heading: HTMLHeadingElement | null) => heading?.focus();

/** Nothing is written to disk until Finish, so leaving halfway leaves nothing behind. */
export function FirstRun() {
  const [passcode, setPasscode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [folders, setFolders] = useState<Folders>();

  return (
    <main className="card">
      {!recoveryCode ? (
        <PasscodeStep
          onDone={async (chosen) => {
            setPasscode(chosen);
            setRecoveryCode((await invoke('vault:newRecoveryCode', undefined)).recoveryCode);
          }}
        />
      ) : !folders ? (
        <RecoveryCodeStep
          recoveryCode={recoveryCode}
          onDone={async () => {
            const { libraryDir, backupDir, handoffDir } = await invoke('settings:get', undefined);
            setFolders({ libraryDir, backupDir, handoffDir });
          }}
        />
      ) : (
        <FoldersStep
          folders={folders}
          onChange={setFolders}
          onDone={async () => {
            await invoke('settings:update', folders);
            await invoke('vault:create', { passcode, recoveryCode }); // App then shows Today
          }}
        />
      )}
    </main>
  );
}

function PasscodeStep({ onDone }: { onDone(passcode: string): Promise<void> }) {
  const [passcode, setPasscode] = useState('');
  const [again, setAgain] = useState('');
  const { error, run } = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(() => onDone(passcode));
  };

  return (
    <form onSubmit={submit}>
      <h1>Choose a passcode</h1>
      <p id="passcode-help">
        At least 6 characters. Without it or your recovery code, your data cannot be opened.
      </p>
      <Field
        label="Passcode"
        value={passcode}
        onChange={setPasscode}
        aria-describedby="passcode-help"
        autoFocus
      />
      <Field label="Type it again" value={again} onChange={setAgain} help={mismatchHelp(passcode, again)} />
      <ErrorText text={error} />
      <div className="actions">
        <button className="primary" disabled={!canUsePasscode(passcode, again)}>
          Continue
        </button>
      </div>
    </form>
  );
}

function RecoveryCodeStep({ recoveryCode, onDone }: { recoveryCode: string; onDone(): Promise<void> }) {
  const [kept, setKept] = useState(false);
  const next = useAction();
  const print = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void next.run(onDone);
  };

  return (
    <form onSubmit={submit}>
      <p className="print-only">Teacher's Helper</p>
      <h1 tabIndex={-1} ref={focusHeading}>
        Your recovery code
      </h1>
      <p className="code recovery-code" data-testid="recovery-code">
        {recoveryCode}
      </p>
      <p>If you forget your passcode, this code is the only way back to your data. Nobody else has it.</p>
      <div className="no-print">
        <button type="button" onClick={() => void print.run(() => invoke('print:window', undefined))}>
          Print
        </button>
        <ErrorText text={print.error} />
        <label className="check">
          <input type="checkbox" checked={kept} onChange={(event) => setKept(event.target.checked)} />I have printed or
          written down this code
        </label>
        <ErrorText text={next.error} />
        <div className="actions">
          <button className="primary" disabled={!kept}>
            Continue
          </button>
        </div>
      </div>
    </form>
  );
}

interface FoldersStepProps {
  folders: Folders;
  onChange(folders: Folders): void;
  onDone(): Promise<void>;
}

function FoldersStep({ folders, onChange, onDone }: FoldersStepProps) {
  const { error, run } = useAction();

  const change = (key: keyof Folders, label: string) =>
    run(async () => {
      const picked = await invoke('dialog:pickFolder', { title: label, defaultPath: folders[key] });
      if (picked !== null) onChange({ ...folders, [key]: picked });
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(onDone);
  };

  return (
    <form onSubmit={submit}>
      <h1 tabIndex={-1} ref={focusHeading}>
        Where things are kept
      </h1>
      <table className="folders">
        <tbody>
          {FOLDER_ROWS.map(({ key, label }) => (
            <tr key={key}>
              <th scope="row" id={key}>
                {label}
              </th>
              <td className="path">{folders[key]}</td>
              <td>
                <button type="button" aria-describedby={key} onClick={() => void change(key, label)}>
                  Change…
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ErrorText text={error} />
      <div className="actions">
        <button className="primary">Finish</button>
      </div>
    </form>
  );
}
