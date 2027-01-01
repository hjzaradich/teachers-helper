import { join } from 'node:path';

export interface Paths {
  userData: string;
  vaultFile: string;
  keysFile: string;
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
    attachmentsDir: join(userData, 'attachments'),
    snapshotsDir: join(userData, 'snapshots'),
    settingsFile: join(userData, 'settings.json'),
    defaultLibraryDir: join(visible, 'Library'),
    defaultBackupDir: join(visible, 'Backups'),
    defaultHandoffDir: join(visible, 'Claude hand-off'),
  };
}
