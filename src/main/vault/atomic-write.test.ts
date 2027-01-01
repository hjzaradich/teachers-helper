import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanStaleTemp, writeFileAtomic } from './atomic-write';

const system = vi.hoisted(() => ({ isWindows: false }));
vi.mock('../platform', () => system);
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return { ...real, open: vi.fn(real.open) };
});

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

  it('keeps a file private unless told otherwise', async () => {
    const mode = () => statSync(p).mode & 0o777;
    await writeFileAtomic(p, Buffer.from('one')); expect(mode()).toBe(0o600);
    await writeFileAtomic(p, Buffer.from('two'), 0o644); expect(mode()).toBe(0o644 & ~process.umask());
  });

  it('removes its temp file when the rename fails', async () => {
    mkdirSync(p);                                            // a file cannot be renamed over a folder
    await expect(writeFileAtomic(p, Buffer.from('one'))).rejects.toThrow();
    expect(readdirSync(dir)).toEqual(['vault.thdb']);
  });
});

describe('flushing the folder', () => {
  // Opens the temp file as usual, then refuses the folder, as Windows refuses to flush one.
  const refuseFolder = async () => {
    const { open: real } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    vi.mocked(open).mockImplementation((path, ...rest) =>
      path === dir ? Promise.reject(new Error('EPERM')) : real(path, ...rest));
  };
  beforeEach(refuseFolder);
  afterEach(() => { system.isWindows = false; vi.mocked(open).mockReset(); });

  it('is left out on Windows', async () => {
    system.isWindows = true;
    await writeFileAtomic(p, Buffer.from('one')); expect(readFileSync(p, 'utf8')).toBe('one');
  });

  it('is done everywhere else, and a failure is not hidden', async () => {
    system.isWindows = false;
    await expect(writeFileAtomic(p, Buffer.from('one'))).rejects.toThrow('EPERM');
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
