import { open, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isWindows } from '../platform';

const tempPath = (path: string): string => `${path}.tmp`;

/**
 * Replaces the file in one step: after a crash it holds either the old bytes or the new ones.
 * Calls for the same path must not overlap, because they share a temp file.
 * Only this account can read the file, unless `mode` says otherwise.
 */
export async function writeFileAtomic(path: string, bytes: Uint8Array, mode = 0o600): Promise<void> {
  const temp = tempPath(path);
  try {
    const file = await open(temp, 'w', mode);
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, path);
  } catch (error) {
    // Frees the space if the disk is full. The first error is the one that matters.
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }
  await syncFolder(dirname(path));
}

/** Deletes the file, if there is one, so that it stays deleted after a power loss. */
export async function removeFile(path: string): Promise<void> {
  await rm(path, { force: true });
  await syncFolder(dirname(path));
}

/** Deletes the half-written file that a crash during a save can leave behind. */
export async function cleanStaleTemp(path: string): Promise<void> {
  await rm(tempPath(path), { force: true });
}

// Makes a rename or delete survive a power loss.
async function syncFolder(path: string): Promise<void> {
  // Windows (win32) cannot flush a folder.
  if (isWindows) return;
  const folder = await open(path, 'r');
  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
}
