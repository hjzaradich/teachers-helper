import { useId } from 'react';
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
        {status.data?.lastError ? (
          <ErrorText text={status.data.lastError} />
        ) : (
          status.data && <p>{status.data.lastOkAt ? `Last backup: ${timeText(status.data.lastOkAt)}` : 'No backup yet.'}</p>
        )}
        <button type="button" onClick={() => void backUpNow()}>
          Back up now
        </button>
      </div>
      <ErrorText text={error ?? status.error ?? backups.error} />
      <p>{BACKUP_PASSCODE_NOTE}</p>
      <p>Restoring a backup replaces everything in the app. A copy of what was there is kept on this computer.</p>
      <RestoreList copies={backups.data?.map((info) => backupCopy(info)) ?? []} />
    </section>
  );
}
