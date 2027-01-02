import { join } from 'node:path';

export interface Paths {
  userData: string;
  vaultFile: string;
  keysFile: string;
  /** A second copy of the keys file, for when the first is missing or damaged. */
  keysCopyFile: string;
  /** Keys for data that is about to be put in place. It is there only while a change of keys runs, or after one that was cut short. */
  keysNextFile: string;
  attachmentsDir: string;
  snapshotsDir: string;
  settingsFile: string;
  defaultLibraryDir: string;
  defaultBackupDir: string;
  defaultHandoffDir: string;
}

export function resolvePaths(userData: string, documents: string): Paths {
  const visible = join(documents, "Teacher's Helper");
  return {
    userData,
    vaultFile: join(userData, 'vault.thdb'),
    keysFile: join(userData, 'vault.keys.json'),
    keysCopyFile: join(userData, 'vault.keys.copy.json'),
    keysNextFile: join(userData, 'vault.keys.next.json'),
    attachmentsDir: join(userData, 'attachments'),
    snapshotsDir: join(userData, 'snapshots'),
    settingsFile: join(userData, 'settings.json'),
    defaultLibraryDir: join(visible, 'Library'),
    defaultBackupDir: join(visible, 'Backups'),
    defaultHandoffDir: join(visible, 'Claude hand-off'),
  };
}
