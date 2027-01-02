import { readdirSync } from 'node:fs';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { removeFile, writeFileAtomic } from './atomic-write';

export interface Clock {
  now(): Date;
}

export interface SnapshotInfo {
  id: string;
  path: string;
  takenAt: Date;
}

const MINUTE = 60_000;
const HOUR = 3_600_000;
const KEEP_NEWEST = 10;
const KEEP_HOURS = 24;
const NAME = /^vault-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z\.thdb$/;

const fileName = (takenAt: Date): string => `vault-${takenAt.toISOString().replace(/[-:.]/g, '')}.thdb`;

function parseTime(name: string): Date | undefined {
  const match = NAME.exec(name);
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second, ms] = match;
  const time = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}.${ms}Z`);
  return Number.isNaN(time.getTime()) ? undefined : time;
}

/** Recent copies of the encrypted data file, for recovery from a damaged one. */
export class Snapshots {
  private lastTake: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly dir: string,
    private readonly clock: Clock,
  ) {}

  /** Returns true if a snapshot was written. */
  maybeTake(encrypted: Uint8Array, opts: { force?: boolean } = {}): Promise<boolean> {
    // One at a time, so that two calls cannot choose the same file name.
    const take = this.lastTake.then(() => this.take(encrypted, opts.force ?? false));
    this.lastTake = take.catch(() => {});
    return take;
  }

  /** Removes every snapshot, also one that a crash left half-written. `keep` is asked for each whole one. */
  clear(keep?: (encrypted: Buffer) => boolean): Promise<void> {
    // In turn with the takes, so that one already asked for does not appear afterwards.
    const clear = this.lastTake.then(async () => {
      for (const name of await this.fileNames()) {
        if (!parseTime(name.replace(/\.tmp$/, ''))) continue;
        const path = join(this.dir, name);
        if (keep && parseTime(name) && keep(await readFile(path))) continue;
        await removeFile(path);
      }
    });
    this.lastTake = clear.catch(() => {});
    return clear;
  }

  /** Newest first. */
  async list(): Promise<SnapshotInfo[]> {
    return (await this.fileNames())
      .flatMap((id) => {
        const takenAt = parseTime(id);
        return takenAt ? [{ id, path: join(this.dir, id), takenAt }] : [];
      })
      .sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime());
  }

  /** True if there is a snapshot, or if the folder cannot be read and there might be. */
  mayExist(): boolean {
    try {
      return readdirSync(this.dir).some((name) => parseTime(name) !== undefined);
    } catch (error) {
      return (error as NodeJS.ErrnoException).code !== 'ENOENT';
    }
  }

  /** Keeps the newest ten, plus the newest in each of the last 24 clock hours. */
  async prune(): Promise<void> {
    const all = await this.list();
    const keep = new Set(all.slice(0, KEEP_NEWEST));
    const thisHour = Math.floor(this.clock.now().getTime() / HOUR);
    const hoursSeen = new Set<number>();
    for (const snapshot of all) {
      const hour = Math.floor(snapshot.takenAt.getTime() / HOUR);
      if (hour > thisHour || hour <= thisHour - KEEP_HOURS || hoursSeen.has(hour)) continue;
      hoursSeen.add(hour);
      keep.add(snapshot);
    }
    for (const snapshot of all) {
      if (!keep.has(snapshot)) await rm(snapshot.path, { force: true });
    }
  }

  /** Deletes half-written snapshots that a crash can leave behind. */
  async cleanStaleTemps(): Promise<void> {
    for (const name of await this.fileNames()) {
      if (name.endsWith('.thdb.tmp')) await rm(join(this.dir, name), { force: true });
    }
  }

  private async fileNames(): Promise<string[]> {
    try {
      return await readdir(this.dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  private async take(encrypted: Uint8Array, force: boolean): Promise<boolean> {
    const now = this.clock.now().getTime();
    const taken = (await this.list()).map((s) => s.takenAt.getTime());
    // Measured both ways, so a snapshot dated in the future (the clock was set back) blocks nothing.
    if (!force && taken.some((time) => Math.abs(now - time) < MINUTE)) return false;
    let time = now;
    while (taken.includes(time)) time++;
    await mkdir(this.dir, { recursive: true });
    await writeFileAtomic(join(this.dir, fileName(new Date(time))), encrypted);
    return true;
  }
}
