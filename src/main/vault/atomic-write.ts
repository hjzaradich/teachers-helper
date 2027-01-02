import { randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isWindows } from '../platform';

const tempPath = (path: string): string => `${path}.tmp`;

/**
 * Replaces the file in one step: after a crash it holds either the old bytes or the new ones.
 * Only this account can read it. Calls for the same path must not overlap, because they share a temp file.
 */
export async function writeFileAtomic(path: string, bytes: Uint8Array): Promise<void> {
  await replaceFile(path, tempPath(path), bytes, 0o600);
  await syncFolder(dirname(path));
}

/** The same for a file she chose, in a folder that is not the app's own. Others may need to read it. */
export async function writeChosenFile(path: string, bytes: Uint8Array): Promise<void> {
  // A name that none of her files has, and that is short however long hers is.
  await replaceFile(path, join(dirname(path), `.${randomUUID()}.tmp`), bytes, 0o666);
  // The file is in place by now, and some drives cannot flush a folder.
  await syncFolder(dirname(path)).catch((error: NodeJS.ErrnoException) =>
    console.error('A folder could not be flushed:', error.code),
  );
}

async function replaceFile(path: string, temp: string, bytes: Uint8Array, mode: number): Promise<void> {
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
}

/** Deletes the file, if there is one, so that it stays deleted after a power loss. */
export async function removeFile(path: string): Promise<void> {
  await rm(path, { force: true });
  await syncFolder(dirname(path)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error; // without the folder there was no file either
  });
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
