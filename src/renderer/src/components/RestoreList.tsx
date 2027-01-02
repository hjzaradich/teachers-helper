import { useId, useRef, useState, type FormEvent } from 'react';
import type { BackupInfo, UnlockFailure, UnlockResult } from '../../../shared/types';
import { invoke, messageOf } from '../api';
import { useAction } from '../hooks/useAction';
import { onEscape } from '../on-escape';
import { clearBanner, showBanner } from './Banners';
import { ErrorText } from './ErrorText';
import { Field } from './Field';

export const BACKUP_PASSCODE_NOTE =
  'A backup opens with the passcode or recovery code you had when it was made.';
export const NO_BACKUPS_HERE =
  'There are no copies to restore here. Choose another folder: the one that holds the folders named TH-backup.';

const WRONG_SECRET = 'That does not open this copy. Type the passcode or recovery code you had when it was made.';
const STILL_LOCKED = 'Your data is restored. To open it, use your recovery code and choose a new passcode.';
const sampleFiles = (count: number) => (count === 1 ? '1 work sample file' : `${count} work sample files`);

/** What to say about the work samples that a restore did not bring back, if any. */
function lostNote({ missingFiles, unansweredFiles }: Extract<UnlockResult, { ok: true }>): string | null {
  const notes = [
    unansweredFiles &&
      `The backup folder did not answer for ${sampleFiles(unansweredFiles)}. The backup has not changed: ` +
        'restore it again when the folder answers, before you add anything new. A cloud folder needs to be online.',
    missingFiles &&
      `${sampleFiles(missingFiles)} could not be found whole in the backup. ` +
        'Check that the folder TH-attachments is complete and beside your backups, then restore again, before you add anything new.',
  ].filter(Boolean);
  return notes.length ? `Your data is restored. ${notes.join(' ')}` : null;
}

function explain(reason: UnlockFailure, { unusable }: Copy): string {
  switch (reason) {
    case 'wrong-passcode':
      return WRONG_SECRET;
    case 'corrupt':
      return unusable ?? 'This copy is damaged and cannot be restored. Choose another one.';
    case 'keys-unusable':
      return 'The file that unlocks your data is missing or damaged, so this copy cannot be opened. Choose a backup.';
    case 'newer-version':
      return "This copy was made by a newer version of Teacher's Helper. Install the newest version to restore it.";
  }
}

/** A date and time the way this computer writes them. With seconds, to tell two copies apart. */
export const timeText = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

/** A snapshot or a backup, as a row to restore from. */
export interface Copy {
  key: string;
  madeAt: string;
  /** What kind of copy it is, where both kinds are listed. */
  kind?: string;
  /** What to say if it does not open, if not that it is damaged. */
  unusable?: string;
  restore(passcode: string): Promise<UnlockResult>;
}

export const backupCopy = ({ id, createdAt }: BackupInfo, dir?: string, kind?: string): Copy => ({
  key: `backup ${id}`,
  madeAt: createdAt,
  kind,
  restore: (passcode) => invoke('backup:restore', { id, dir, passcode }),
});

export const snapshotCopy = ({ id, takenAt }: { id: string; takenAt: string }): Copy => ({
  key: `snapshot ${id}`,
  madeAt: takenAt,
  kind: 'Automatic copy',
  // It is opened by the keys that are here now, which may not be the ones it was made with.
  unusable: 'This copy cannot be opened now. It is damaged, or it was made while you had another passcode. Choose another one.',
  restore: (passcode) => invoke('vault:recoverFrom', { id, passcode }),
});

const isLocked = async () => (await invoke('vault:status', undefined)).state === 'locked';

interface RestoreListProps {
  copies: Copy[];
  /** Tried as soon as she picks a copy. Without it, or if it is wrong, she is asked. */
  passcode?: string;
  /** Called after a restore that leaves the data locked, when this list is still on the page. */
  onStillLocked?(): void;
}

/** Copies of the data, each with a Restore… button. If a restore works, App shows the next screen. */
export function RestoreList({ copies, passcode, onStillLocked }: RestoreListProps) {
  const [asking, setAsking] = useState<string | null>(null);
  const [lastTried, setLastTried] = useState<string | null>(null);
  const { error, run } = useAction();

  const restore = (copy: Copy, secret: string) =>
    run(async () => {
      setLastTried(copy.key);
      clearBanner('restore-missing');
      // Restoring from Settings locks first, and that takes this list off the page.
      const wasLocked = await isLocked();
      try {
        const result = await copy.restore(secret);
        if (!result.ok) {
          if (result.reason === 'wrong-passcode') setAsking(copy.key);
          return explain(result.reason, copy);
        }
        const lost = lostNote(result);
        if (lost) showBanner('restore-missing', lost);
      } catch (thrown) {
        if (!wasLocked && (await isLocked())) showBanner('restore', messageOf(thrown));
        throw thrown;
      }
      if (await isLocked()) {
        showBanner('restore', STILL_LOCKED);
        onStillLocked?.();
      }
    });

  const pick = (copy: Copy) => {
    if (asking === copy.key) {
      setAsking(null);
      return void run(async () => {}); // clears the error, unless a restore is still to say how it went
    }
    if (passcode !== undefined) {
      setAsking(null);
      return void restore(copy, passcode);
    }
    setLastTried(null);
    setAsking(copy.key);
  };

  if (copies.length === 0) return null;
  return (
    <ul className="copies">
      {copies.map((copy) => (
        <CopyRow
          key={copy.key}
          copy={copy}
          asking={asking === copy.key}
          error={lastTried === copy.key ? error : null}
          onPick={() => pick(copy)}
          onRestore={(secret) => void restore(copy, secret)}
        />
      ))}
    </ul>
  );
}

interface CopyRowProps {
  copy: Copy;
  asking: boolean;
  error: string | null;
  onPick(): void;
  onRestore(secret: string): void;
}

function CopyRow({ copy, asking, error, onPick, onRestore }: CopyRowProps) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    onPick(); // a second press of Restore… closes the form
    button.current?.focus();
  };
  return (
    <li>
      <div className="copy">
        <span id={id}>
          {timeText(copy.madeAt)}
          {copy.kind && <span className="kind"> {copy.kind}</span>}
        </span>
        <button type="button" ref={button} aria-describedby={id} aria-expanded={asking} onClick={onPick}>
          Restore…
        </button>
      </div>
      {asking ? <SecretForm error={error} onRestore={onRestore} onClose={close} /> : <ErrorText text={error} />}
    </li>
  );
}

interface SecretFormProps extends Pick<CopyRowProps, 'error' | 'onRestore'> {
  onClose(): void;
}

function SecretForm({ error, onRestore, onClose }: SecretFormProps) {
  const [secret, setSecret] = useState('');
  const errorId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onRestore(secret);
  };
  return (
    <form onSubmit={submit} onKeyDown={onEscape(onClose)}>
      <Field
        label="Passcode"
        value={secret}
        onChange={setSecret}
        errorId={error === WRONG_SECRET ? errorId : undefined}
        autoFocus
      />
      <ErrorText text={error} id={errorId} />
      <div className="actions">
        <button className="primary">Restore</button>
      </div>
    </form>
  );
}

/** Says which folder is listed, if she chose one, and lets her choose. */
export function ChooseFolder({ dir, onChoose }: { dir?: string; onChoose(dir: string): void }) {
  const { error, run } = useAction();
  const choose = () =>
    run(async () => {
      const picked = await invoke('dialog:pickFolder', { title: 'Backups', defaultPath: dir });
      if (picked !== null) onChoose(picked);
    });
  return (
    <>
      {dir && <p className="path">{dir}</p>}
      <button type="button" onClick={() => void choose()}>
        Choose another folder…
      </button>
      <ErrorText text={error} />
    </>
  );
}
