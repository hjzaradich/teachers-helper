import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Snapshots } from './snapshots';

const bytes = Buffer.from('encrypted');
const two = (n: number) => String(n).padStart(2, '0');
let time: Date;
const clock = { now: () => time, set: (to: string | Date) => { time = new Date(to); } };
let root: string;
let dir: string;
let snaps: Snapshots;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'th-snapshots-'));
  dir = join(root, 'snapshots');
  snaps = new Snapshots(dir, clock);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('Snapshots', () => {
  it('takes at most one a minute unless forced', async () => {
    clock.set('2027-01-04T12:00:00Z'); expect(await snaps.maybeTake(bytes)).toBe(true);
    clock.set('2027-01-04T12:00:30Z'); expect(await snaps.maybeTake(bytes)).toBe(false);
    clock.set('2027-01-04T12:00:31Z'); expect(await snaps.maybeTake(bytes, { force: true })).toBe(true);
    clock.set('2027-01-04T12:01:31Z'); expect(await snaps.maybeTake(bytes)).toBe(true);
    expect((await snaps.list()).map((s) => s.id)[0]).toBe('vault-20270104T120131000Z.thdb');
  });

  it('keeps the newest ten plus one per hour for a day', async () => {
    for (let h = 29; h >= 0; h--) { clock.set(new Date(Date.UTC(2027, 0, 5, 12, 30) - h * 3_600_000)); await snaps.maybeTake(bytes, { force: true }); }
    clock.set('2027-01-05T12:30:00Z'); await snaps.prune();
    const kept = await snaps.list();
    expect(kept).toHaveLength(24);
    expect(kept.at(-1)!.takenAt.toISOString()).toBe('2027-01-04T13:30:00.000Z');
  });

  it('keeps only ten when they all fall in one hour', async () => {
    for (let m = 16; m <= 30; m++) { clock.set(`2027-01-04T12:${m}:00Z`); await snaps.maybeTake(bytes, { force: true }); }
    await snaps.prune(); expect(await snaps.list()).toHaveLength(10);
  });

  it('keeps both of two forced snapshots taken in the same millisecond', async () => {
    clock.set('2027-01-04T12:00:00Z');
    const taken = await Promise.all(['a', 'b'].map((s) => snaps.maybeTake(Buffer.from(s), { force: true })));
    expect(taken).toEqual([true, true]);
    expect((await snaps.list()).map((s) => readFileSync(s.path, 'utf8'))).toEqual(['b', 'a']);
  });

  it('still takes snapshots after the clock is set back', async () => {
    clock.set('2027-06-01T12:00:00Z'); await snaps.maybeTake(bytes);
    clock.set('2027-01-04T12:00:00Z'); expect(await snaps.maybeTake(bytes)).toBe(true);
    clock.set('2027-01-04T12:00:30Z'); expect(await snaps.maybeTake(bytes)).toBe(false);
  });

  it('lists nothing when the folder does not exist, and ignores and keeps other files', async () => {
    expect(await snaps.list()).toEqual([]);
    clock.set('2027-01-04T12:00:00Z'); await snaps.maybeTake(bytes);
    const others = ['.DS_Store', 'vault-20270104T120000000Z.thdb.tmp', 'vault-20279904T120000000Z.thdb'];
    for (const name of others) writeFileSync(join(dir, name), 'x');
    await snaps.prune();
    expect((await snaps.list()).map((s) => s.id)).toEqual(['vault-20270104T120000000Z.thdb']);
    for (const name of others) expect(readFileSync(join(dir, name), 'utf8')).toBe('x');
  });

  it('clears half-written snapshots and nothing else', async () => {
    await snaps.cleanStaleTemps();   // no folder yet
    clock.set('2027-01-04T12:00:00Z'); await snaps.maybeTake(bytes);
    for (const name of ['vault-20270104T110000000Z.thdb.tmp', 'notes.tmp']) writeFileSync(join(dir, name), 'x');
    await snaps.cleanStaleTemps();
    expect(readdirSync(dir).sort()).toEqual(['notes.tmp', 'vault-20270104T120000000Z.thdb']);
  });

  it('removes every snapshot, half-written ones too, and nothing else', async () => {
    await snaps.clear(); // no folder yet
    for (let m = 1; m <= 12; m++) { clock.set(`2027-01-04T12:${two(m)}:00Z`); await snaps.maybeTake(bytes, { force: true }); }
    for (const name of ['vault-20270104T110000000Z.thdb.tmp', 'notes.txt']) writeFileSync(join(dir, name), 'x');
    clock.set('2027-01-04T13:00:00Z');
    // A take that was asked for first is removed too, and one asked for after stays.
    await Promise.all([snaps.maybeTake(bytes), snaps.clear()]);
    expect(readdirSync(dir)).toEqual(['notes.txt']);
    expect(await snaps.maybeTake(bytes)).toBe(true);
    expect(await snaps.list()).toHaveLength(1);
  });
});
