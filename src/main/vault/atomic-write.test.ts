import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanStaleTemp, writeFileAtomic } from './atomic-write';

let dir: string;
let p: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'th-atomic-')); p = join(dir, 'vault.thdb'); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('writeFileAtomic', () => {
  it('replaces the file and leaves no temp file', async () => {
    await writeFileAtomic(p, Buffer.from('one')); await writeFileAtomic(p, Buffer.from('two'));
    expect(readFileSync(p, 'utf8')).toBe('two'); expect(existsSync(p + '.tmp')).toBe(false);
  });

  it('keeps the old file when the write cannot complete', async () => {
    await writeFileAtomic(p, Buffer.from('one'));
    mkdirSync(p + '.tmp');                                   // makes the temp write fail
    await expect(writeFileAtomic(p, Buffer.from('two'))).rejects.toThrow();
    expect(readFileSync(p, 'utf8')).toBe('one');
  });

  it('removes its temp file when the rename fails', async () => {
    mkdirSync(p);                                            // a file cannot be renamed over a folder
    await expect(writeFileAtomic(p, Buffer.from('one'))).rejects.toThrow();
    expect(readdirSync(dir)).toEqual(['vault.thdb']);
  });
});

describe('cleanStaleTemp', () => {
  it('clears a temp file left by a crash and leaves the vault alone', async () => {
    await writeFileAtomic(p, Buffer.from('good')); writeFileSync(p + '.tmp', 'half-writ');
    await cleanStaleTemp(p);
    expect(existsSync(p + '.tmp')).toBe(false); expect(readFileSync(p, 'utf8')).toBe('good');
  });

  it('does nothing when there is no temp file', async () => {
    await expect(cleanStaleTemp(p)).resolves.toBeUndefined();
  });
});
