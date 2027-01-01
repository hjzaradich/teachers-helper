// Work samples as encrypted files beside the database, each under a key of its own, which the row
// that names the file keeps. So write the file before its row, and delete a row before its file.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { decryptBytes, encryptBytes } from '../crypto/envelope';
import { removeFile, writeFileAtomic } from './atomic-write';
import type { Vault } from './vault';

export type AttachmentPart = 'file' | 'thumb';

// An id becomes a file name. No dot, so that no id can end like the name of another file.
const ID = '[A-Za-z0-9_-]{1,80}';
const SAFE_ID = new RegExp(`^${ID}$`);
const OWN_FILE = new RegExp(`^(${ID})(\\.thumb)?\\.tha(\\.tmp)?$`);
const STRAY_AFTER_MS = 30 * 86_400_000;

export const newFileKey = (): Buffer => randomBytes(32);

const nameOf = (id: string, part: AttachmentPart) => `${id}${part === 'thumb' ? '.thumb' : ''}.tha`;

/** A file in the folder that backups share. A thumbnail can be written again, so its name says which. */
export const STORED_NAME = new RegExp(`^${ID}(\\.thumb\\.[0-9a-f]{16})?\\.tha$`);

/** The name on this computer of a file in the shared folder. */
export const localName = (stored: string): string => stored.replace(/\.thumb\.[0-9a-f]{16}\.tha$/, '.thumb.tha');

// What a restore could not bring back, by its name in the shared folder. Backups go on listing it,
// so that it is not removed while a row may need it. Beside the files, so that a restore that fails
// puts it back with them.
const OWED = 'owed.json';
const owedSchema = z.array(z.object({ name: z.string().regex(STORED_NAME), bytes: z.int().nonnegative() }));

export type Owed = z.infer<typeof owedSchema>[number];

export const owedFile = (dir: string): string => join(dir, OWED);

/** Empty if there is no list. Null if there is one and it cannot be read: it is then not to be written over. */
export async function readOwed(dir: string): Promise<Owed[] | null> {
  try {
    return owedSchema.parse(JSON.parse(await readFile(owedFile(dir), 'utf8')));
  } catch (error) {
    const { code, name } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT') return [];
    console.error('The list of attachments still to come cannot be read', code ?? name);
    return null;
  }
}

export const owedBytes = (owed: Owed[]): Buffer => Buffer.from(JSON.stringify(owed));

/** Their rows are gone, so nothing is to bring them back. */
async function forgetOwed(dir: string, ids: string[]): Promise<void> {
  const owed = await readOwed(dir);
  if (!owed) return;
  const gone = new Set(ids);
  const kept = owed.filter(({ name }) => !gone.has(name.slice(0, name.indexOf('.'))));
  if (kept.length === owed.length) return;
  await (kept.length ? writeFileAtomic(owedFile(dir), owedBytes(kept)) : removeFile(owedFile(dir)));
}

/** True for the name of a whole attachment file. */
export const isAttachmentName = (name: string): boolean => OWN_FILE.test(name) && !name.endsWith('.tmp');

export const isThumbName = (name: string): boolean => name.endsWith('.thumb.tha');

// By folder, so that everything that changes one takes turns: a sweep must not run in the middle of
// a restore.
const turns = new Map<string, Promise<unknown>>();

/** Runs `step` while nothing else writes or removes attachments in this folder. */
export function whileAttachmentsHeld<T>(dir: string, step: () => Promise<T>): Promise<T> {
  const result = (turns.get(dir) ?? Promise.resolve()).then(step);
  turns.set(dir, result.catch(() => {}));
  return result;
}

/**
 * Gives every attachment 30 days from `now` before a sweep may remove it. For when an older database
 * is put in place, which may not know them. Never rejects.
 */
export async function restartStrayClocks(dir: string, now: Date): Promise<void> {
  const failed = (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') console.error('The time of an attachment could not be set', error.code);
  };
  const names = await readdir(dir).catch((error) => {
    failed(error);
    return [];
  });
  for (const name of names) {
    if (OWN_FILE.test(name)) await utimes(join(dir, name), now, now).catch(failed);
  }
}

export class Attachments {
  constructor(private readonly options: { dir: string }) {}

  /** A thumbnail can be written again. A file cannot. */
  write(id: string, part: AttachmentPart, key: Uint8Array, bytes: Uint8Array): Promise<void> {
    return this.inTurn(async () => {
      const path = this.pathOf(id, part);
      if (part === 'file' && existsSync(path)) throw new Error('That attachment is already there');
      await mkdir(this.options.dir, { recursive: true });
      await writeFileAtomic(path, encryptBytes(Buffer.from(key), bytes, labelOf(id, part)));
    });
  }

  /** Null if it is not there. Throws IntegrityError if it is not what was written under this id and key. */
  async read(id: string, part: AttachmentPart, key: Uint8Array): Promise<Buffer | null> {
    const path = this.pathOf(id, part);
    let encrypted: Buffer;
    try {
      encrypted = await readFile(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    return decryptBytes(Buffer.from(key), encrypted, labelOf(id, part));
  }

  remove(ids: string[]): Promise<void> {
    return this.inTurn(async () => {
      // All checked before any is removed.
      const paths = ids.flatMap((id) => [this.pathOf(id, 'file'), this.pathOf(id, 'thumb')]);
      if (!existsSync(this.options.dir)) return;
      for (const path of paths) {
        await removeFile(path);
        await removeFile(`${path}.tmp`);
      }
      await forgetOwed(this.options.dir, ids);
    });
  }

  /**
   * Removes files of ids that no row knows, 30 days after they were written or, if later, after an
   * older database was put in place. Returns how many.
   */
  sweep(known: Set<string>, now: Date): Promise<number> {
    return this.inTurn(async () => {
      let removed = 0;
      for (const name of await this.names()) {
        const [, id, , half] = OWN_FILE.exec(name) ?? [];
        if (!id || (!half && known.has(id))) continue;
        const path = join(this.options.dir, name);
        if (now.getTime() - (await stat(path)).mtimeMs <= STRAY_AFTER_MS) continue;
        await removeFile(path);
        removed++;
      }
      return removed;
    });
  }

  private async names(): Promise<string[]> {
    try {
      return await readdir(this.options.dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  private pathOf(id: string, part: AttachmentPart): string {
    if (!SAFE_ID.test(id)) throw new Error('That is not an attachment id');
    return join(this.options.dir, nameOf(id, part));
  }

  // One change at a time: two writes of one file would share its temporary file.
  private inTurn<T>(step: () => Promise<T>): Promise<T> {
    return whileAttachmentsHeld(this.options.dir, step);
  }
}

/** To be called on a new day. A failure is logged and tried again the next day. */
export function sweepAttachments(vault: Pick<Vault, 'read'>, attachments: Attachments, now: Date): Promise<void> {
  // Read at once: the caller is between an unlock and the first window hearing of it.
  const known = new Set(vault.read((db) => db.all<{ id: string }>('SELECT id FROM sample')).map(({ id }) => id));
  return attachments.sweep(known, now).then(
    (removed) => {
      if (removed) console.log('Removed stray attachment files:', removed);
    },
    (error) => console.error('Stray attachment files could not be removed', (error as NodeJS.ErrnoException).code),
  );
}

const labelOf = (id: string, part: AttachmentPart) => `attachment:${part}:${id}`;
