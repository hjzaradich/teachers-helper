import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IntegrityError } from '../crypto/errors';
import { Attachments, newFileKey, sweepAttachments } from './attachments';
import { Db } from './db';
import { migrate } from './migrations';

let tmp: string;
let dir: string;
let files: Attachments;
const key = newFileKey();
const text = (value: string) => Buffer.from(value);
const allBytesIn = (folder: string) => readdirSync(folder).map((name) => readFileSync(join(folder, name), 'latin1')).join('');

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'th-attachments-'));
  dir = join(tmp, 'attachments');
  files = new Attachments({ dir });
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('Attachments', () => {
  it('makes a new key of 32 random bytes each time', () => {
    expect(newFileKey()).toHaveLength(32);
    expect(newFileKey().equals(newFileKey())).toBe(false);
  });

  it('gives back what was written, for the file and its thumbnail', async () => {
    const id = randomUUID();
    await files.write(id, 'file', key, text('page'));
    await files.write(id, 'thumb', key, text('small'));
    expect((await files.read(id, 'file', key))?.toString()).toBe('page');
    expect((await files.read(id, 'thumb', key))?.toString()).toBe('small');
    expect(readdirSync(dir).sort()).toEqual([`${id}.tha`, `${id}.thumb.tha`]);
    if (process.platform !== 'win32') expect(statSync(join(dir, `${id}.tha`)).mode & 0o777).toBe(0o600);
  });

  it('says null for what is not there', async () => {
    expect(await files.read('a', 'file', key)).toBeNull();
    await files.write('a', 'file', key, text('x'));
    expect(await files.read('a', 'thumb', key)).toBeNull();
  });

  it('keeps nothing readable on disk, and opens only what belongs together', async () => {
    await files.write('a', 'file', key, text('Ana Ruiz'));
    await files.write('b', 'file', key, text('other'));
    await files.write('a', 'thumb', key, text('thumb'));
    expect(allBytesIn(dir)).not.toContain('Ana Ruiz');
    await expect(files.read('a', 'file', newFileKey())).rejects.toBeInstanceOf(IntegrityError);
    // One part in place of the other, and one id in place of another.
    await copyFile(join(dir, 'a.tha'), join(dir, 'a.thumb.tha'));
    await expect(files.read('a', 'thumb', key)).rejects.toBeInstanceOf(IntegrityError);
    await copyFile(join(dir, 'b.tha'), join(dir, 'a.tha'));
    await expect(files.read('a', 'file', key)).rejects.toBeInstanceOf(IntegrityError);
    writeFileSync(join(dir, 'a.tha'), 'THV1');
    await expect(files.read('a', 'file', key)).rejects.toBeInstanceOf(IntegrityError);
  });

  it('uses a fresh nonce for every write', async () => {
    await files.write('a', 'thumb', key, text('same'));
    const first = readFileSync(join(dir, 'a.thumb.tha'));
    await files.write('a', 'thumb', key, text('same'));
    expect(readFileSync(join(dir, 'a.thumb.tha')).equals(first)).toBe(false);
  });

  it('never overwrites a file, also when asked twice at once, and does overwrite a thumbnail', async () => {
    const results = await Promise.allSettled([files.write('a', 'file', key, text('1')), files.write('a', 'file', key, text('2'))]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect((await files.read('a', 'file', key))?.toString()).toBe('1');
    await Promise.all([files.write('a', 'thumb', key, text('1')), files.write('a', 'thumb', key, text('2'))]);
    expect((await files.read('a', 'thumb', key))?.toString()).toBe('2');
  });

  it.each(['', '.', '..', '../a', 'a/b', 'a\\b', 'a.thumb', 'a\0', 'x'.repeat(81)])('refuses the id %j', async (id) => {
    await expect(files.write(id, 'file', key, text('x'))).rejects.toThrow('not an attachment id');
    await expect(files.read(id, 'file', key)).rejects.toThrow('not an attachment id');
    await expect(files.remove(['a', id])).rejects.toThrow('not an attachment id');
    expect(existsSync(dir)).toBe(false);
  });

  it('removes both parts of the ids given, and nothing else', async () => {
    await files.remove(['a']); // no folder yet
    for (const id of ['a', 'b']) {
      await files.write(id, 'file', key, text('x'));
      await files.write(id, 'thumb', key, text('x'));
    }
    await files.remove(['a', 'not-there']);
    expect(readdirSync(dir).sort()).toEqual(['b.tha', 'b.thumb.tha']);
  });

  it('sweeps by the ids in the sample table', async () => {
    const db = await Db.create();
    migrate(db);
    db.run("INSERT INTO student(id, code, name, sort_name, practice, created_at) VALUES('s','AAAA','Made Up','up made',1,'')");
    db.run("INSERT INTO sample(id, student_id, title, type, bytes, day, at, key) VALUES('known','s','t','image/jpeg',1,'','',x'00')");
    for (const id of ['known', 'stray']) await files.write(id, 'file', key, text('x'));
    await sweepAttachments({ read: (fn) => fn(db) }, files, new Date(Date.now() + 31 * 86_400_000));
    expect(readdirSync(dir)).toEqual(['known.tha']);
    db.close();
  });

  it('sweeps away files that no row knows and that are more than 30 days old', async () => {
    const now = new Date('2027-03-01T12:00:00Z');
    expect(await files.sweep(new Set(), now)).toBe(0); // no folder yet
    for (const id of ['known', 'old', 'recent']) await files.write(id, 'file', key, text('x'));
    await files.write('old', 'thumb', key, text('x'));
    writeFileSync(join(dir, 'cut.tha.tmp'), 'x');
    writeFileSync(join(dir, 'holiday.jpg'), 'x');
    const age = (name: string, days: number) => {
      const time = new Date(now.getTime() - days * 86_400_000);
      utimesSync(join(dir, name), time, time);
    };
    for (const name of ['known.tha', 'old.tha', 'old.thumb.tha', 'cut.tha.tmp', 'holiday.jpg']) age(name, 31);
    age('recent.tha', 29);
    expect(await files.sweep(new Set(['known']), now)).toBe(3);
    expect(readdirSync(dir).sort()).toEqual(['holiday.jpg', 'known.tha', 'recent.tha']);
  });
});
