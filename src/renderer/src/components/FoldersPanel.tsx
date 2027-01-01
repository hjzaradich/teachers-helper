import { useId } from 'react';
import { useAction } from '../hooks/useAction';
import { useSettings } from '../hooks/useSettings';
import { ErrorText } from './ErrorText';
import { FolderTable } from './FolderTable';

export function FoldersPanel() {
  const { settings, error: loadError, update } = useSettings();
  const { error, run } = useAction();
  const headingId = useId();

  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Folders</h2>
      {settings && (
        <FolderTable
          folders={settings}
          run={run}
          onPicked={(key, dir) => update({ [key]: dir })}
          notes={{ backupDir: 'Earlier backups stay in the old folder.' }}
        />
      )}
      <ErrorText text={error ?? loadError} />
    </section>
  );
}
