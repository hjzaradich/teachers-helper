import { useState, type FormEvent } from 'react';
import { invoke } from '../api';
import { ActionLink } from '../components/ActionLink';
import { showBanner } from '../components/Banners';
import { ErrorText } from '../components/ErrorText';
import { Field } from '../components/Field';
import { FolderTable, type Folders } from '../components/FolderTable';
import { RecoveryCodeForm } from '../components/RecoveryCodeForm';
import {
  BACKUP_PASSCODE_NOTE,
  backupCopy,
  ChooseFolder,
  NO_BACKUPS_HERE,
  RestoreList,
} from '../components/RestoreList';
import { focusHeading } from '../focus-heading';
import { useAction } from '../hooks/useAction';
import { useQuery } from '../hooks/useQuery';
import { canUsePasscode, mismatchHelp } from '../new-passcode';

/** Nothing is written to disk until Finish, so leaving halfway leaves nothing behind. */
export function FirstRun() {
  const [passcode, setPasscode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [folders, setFolders] = useState<Folders>();
  const [restoring, setRestoring] = useState(false);

  if (restoring) return <RestoreView onBack={() => setRestoring(false)} />;
  return (
    <main className="card">
      {!recoveryCode ? (
        <>
          <PasscodeStep
            onDone={async (chosen) => {
              setPasscode(chosen);
              setRecoveryCode((await invoke('vault:newRecoveryCode', undefined)).recoveryCode);
            }}
          />
          <p>
            <ActionLink onClick={() => setRestoring(true)}>Restore from a backup</ActionLink>
          </p>
        </>
      ) : !folders ? (
        <RecoveryCodeForm
          title="Your recovery code"
          level="h1"
          recoveryCode={recoveryCode}
          doneLabel="Continue"
          onDone={async () => {
            const { libraryDir, backupDir, handoffDir } = await invoke('settings:get', undefined);
            setFolders({ libraryDir, backupDir, handoffDir });
          }}
        />
      ) : (
        <FoldersStep
          folders={folders}
          onChange={setFolders}
          onDone={async (practice) => {
            await invoke('settings:update', folders);
            await invoke('vault:create', { passcode, recoveryCode }); // App then shows Today
            // Today is up by now and this step is gone, so a failure is said at the top of the screen.
            if (practice) {
              await invoke('practice:load', undefined).catch(() =>
                showBanner('practice', 'The practice class could not be loaded.'),
              );
            }
          }}
        />
      )}
    </main>
  );
}

/** In place of the first step, for a new computer or after the data was lost. */
function RestoreView({ onBack }: { onBack(): void }) {
  const [dir, setDir] = useState<string>();
  const backups = useQuery('backup:list', { dir }, [], 'backup:changed');

  return (
    <main className="card">
      <h1 tabIndex={-1} ref={focusHeading}>
        Restore from a backup
      </h1>
      <p>{BACKUP_PASSCODE_NOTE}</p>
      <ErrorText text={backups.error} />
      {backups.data?.length === 0 && <p>{NO_BACKUPS_HERE}</p>}
      <RestoreList copies={backups.data?.map((info) => backupCopy(info, dir)) ?? []} />
      <ChooseFolder dir={dir} onChoose={setDir} />
      <p>
        <ActionLink onClick={onBack}>Set up without a backup</ActionLink>
      </p>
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

interface FoldersStepProps {
  folders: Folders;
  onChange(folders: Folders): void;
  onDone(practice: boolean): Promise<void>;
}

function FoldersStep({ folders, onChange, onDone }: FoldersStepProps) {
  const { error, run } = useAction();
  const [practice, setPractice] = useState(true);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(() => onDone(practice));
  };

  return (
    <form onSubmit={submit}>
      <h1 tabIndex={-1} ref={focusHeading}>
        Where things are kept
      </h1>
      <FolderTable folders={folders} run={run} onPicked={(key, dir) => onChange({ ...folders, [key]: dir })} />
      <label className="check">
        <input type="checkbox" checked={practice} onChange={(event) => setPractice(event.target.checked)} />
        Load a practice class of made-up students
      </label>
      <ErrorText text={error} />
      <div className="actions">
        <button className="primary">Finish</button>
      </div>
    </form>
  );
}
