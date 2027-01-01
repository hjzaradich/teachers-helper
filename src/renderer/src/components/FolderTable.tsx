import type { Settings } from '../../../shared/types';
import { invoke } from '../api';

export type Folders = Pick<Settings, 'libraryDir' | 'backupDir' | 'handoffDir'>;

const ROWS: { key: keyof Folders; label: string }[] = [
  { key: 'libraryDir', label: 'Teaching library' },
  { key: 'backupDir', label: 'Backups' },
  { key: 'handoffDir', label: 'Claude hand-off' },
];

interface FolderTableProps {
  folders: Folders;
  /** From useAction, so that what goes wrong is shown where the rest of the form shows it. */
  run(step: () => Promise<void>): Promise<void>;
  onPicked(key: keyof Folders, dir: string): void | Promise<void>;
  /** A quiet line under a folder. */
  notes?: Partial<Record<keyof Folders, string>>;
}

/** The three folders, each with a Change… button. */
export function FolderTable({ folders, run, onPicked, notes }: FolderTableProps) {
  const change = (key: keyof Folders, label: string) =>
    run(async () => {
      const picked = await invoke('dialog:pickFolder', { title: label, defaultPath: folders[key] });
      if (picked !== null) await onPicked(key, picked);
    });

  return (
    <table className="folders">
      <tbody>
        {ROWS.map(({ key, label }) => (
          <tr key={key}>
            <th scope="row" id={key}>
              {label}
            </th>
            <td className="path">
              {folders[key]}
              {notes?.[key] && <div className="help">{notes[key]}</div>}
            </td>
            <td>
              <button type="button" aria-describedby={key} onClick={() => void change(key, label)}>
                Change…
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
