import { join } from 'node:path';
import { expect, it } from 'vitest';
import { resolvePaths } from './paths';

it('resolves every path from two roots', () => {
  const p = resolvePaths('/u', '/d');
  expect(p).toMatchObject({ vaultFile: join('/u', 'vault.thdb'), keysFile: join('/u', 'vault.keys.json'), keysCopyFile: join('/u', 'vault.keys.copy.json'), keysNextFile: join('/u', 'vault.keys.next.json'), attachmentsDir: join('/u', 'attachments'),
    snapshotsDir: join('/u', 'snapshots'), settingsFile: join('/u', 'settings.json'), defaultLibraryDir: join('/d', "Teacher's Helper", 'Library'),
    defaultBackupDir: join('/d', "Teacher's Helper", 'Backups'), defaultHandoffDir: join('/d', "Teacher's Helper", 'Claude hand-off') });
  expect(p.userData).toBe('/u');
});
