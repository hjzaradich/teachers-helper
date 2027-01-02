import { useId } from 'react';
import type { BackupStatus } from '../../../shared/types';
import { invoke } from '../api';
import { useAction } from '../hooks/useAction';
import { useQuery } from '../hooks/useQuery';
import { ErrorText } from './ErrorText';
import { BACKUP_PASSCODE_NOTE, backupCopy, RestoreList, timeText } from './RestoreList';

export function BackupPanel() {
  const status = useQuery('backup:status', undefined, [], 'backup:changed');
  const backups = useQuery('backup:list', {}, [], 'backup:changed');
  const { error, run } = useAction();
  const headingId = useId();

  // What went wrong with a backup arrives with the status, so that it is said once.
  const backUpNow = () => run(async () => void (await invoke('backup:runNow', undefined)));

  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Backups</h2>
      <div className="backup-status">
        {status.data && (
          <div>
            <ErrorText text={status.data.lastError} />
            <LastBackup {...status.data} />
          </div>
        )}
        <button type="button" onClick={() => void backUpNow()}>
          Back up now
        </button>
      </div>
      <ErrorText text={error ?? status.error ?? backups.error} />
      <p>{BACKUP_PASSCODE_NOTE}</p>
      <p>
        Restoring a backup replaces everything in the app. What is in the app now is backed up first, and will be in this
        list. The passcode and recovery code you had when the backup was made are then the ones to use again.
      </p>
      <RestoreList copies={backups.data?.map((info) => backupCopy(info)) ?? []} />
    </section>
  );
}

function LastBackup({ lastOkAt, lastError }: BackupStatus) {
  if (lastOkAt) return <p>{`${lastError ? 'Last backup that worked' : 'Last backup'}: ${timeText(lastOkAt)}`}</p>;
  // After a failure there may be one in a folder that cannot be read, so nothing is claimed.
  return lastError ? null : <p>No backup yet.</p>;
}
