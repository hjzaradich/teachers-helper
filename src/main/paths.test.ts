import { expect, it } from 'vitest';
import { resolvePaths } from './paths';

it('resolves every path from two roots', () => {
  const p = resolvePaths('/u', '/d');
  expect(p).toMatchObject({ vaultFile: '/u/vault.thdb', keysFile: '/u/vault.keys.json', attachmentsDir: '/u/attachments', snapshotsDir: '/u/snapshots',
    settingsFile: '/u/settings.json', defaultLibraryDir: "/d/Teacher's Helper/Library", defaultBackupDir: "/d/Teacher's Helper/Backups",
    defaultHandoffDir: "/d/Teacher's Helper/Claude hand-off" });
  expect(p.userData).toBe('/u');
});
