import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { link, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { UnlockResult, VaultState } from '../../shared/types';
import { decryptBytes, encryptBytes } from '../crypto/envelope';
import { IntegrityError, WrongSecretError } from '../crypto/errors';
import {
  createKeyFile,
  DEFAULT_KDF,
  parseKeyFile,
  rewrapPasscode,
  unlockWithPasscode,
  unlockWithRecoveryCode,
  type KdfParams,
  type KeyFile,
} from '../crypto/keyfile';
import { normalizeRecoveryCode, RECOVERY_CODE_PATTERN } from '../crypto/recovery-code';
import type { Paths } from '../paths';
import { cleanStaleTemp, writeFileAtomic } from './atomic-write';
import { Db } from './db';
import { latestVersion, migrate, MIGRATIONS, NewerVersionError, type Migration } from './migrations';
import { Persistence } from './persistence';
import { Snapshots, type Clock, type SnapshotInfo } from './snapshots';

const LABEL = 'vault';
const MIN_PASSCODE_LENGTH = 6;

export class VaultLockedError extends Error {
  override name = 'VaultLockedError';

  constructor() {
    super('The vault is locked');
  }
}

interface VaultOptions {
  clock?: Clock;
  kdf?: KdfParams;
  migrations?: Migration[];
  beforeMigrate?: () => Promise<void>;
}

interface VaultEvents {
  state: [VaultState];
  changed: [string[]];
  'save-error': [Error];
  saved: [];
}

/** What exists only while the vault is unlocked. */
interface Session {
  key: Buffer;
  db: Db;
  persistence: Persistence;
}

/** A data file that has been read but not upgraded or put to use. */
interface LoadedFile {
  db: Db;
  encrypted: Buffer;
}

type Attempt<T> = { ok: true; value: T } | Extract<UnlockResult, { ok: false }>;

/** The encrypted data file and its keys: set up, unlocked, changed, locked and recovered here. */
export class Vault extends EventEmitter<VaultEvents> {
  private readonly clock: Clock;
  private readonly kdf: KdfParams;
  private readonly migrations: Migration[];
  private readonly beforeMigrate: () => Promise<void>;
  private readonly snapshots: Snapshots;
  private session: Session | undefined;
  private lastStep: Promise<unknown> = Promise.resolve();
  private locking: Promise<void> | undefined;

  constructor(
    private readonly paths: Paths,
    opts: VaultOptions = {},
  ) {
    super();
    this.clock = opts.clock ?? { now: () => new Date() };
    this.kdf = opts.kdf ?? DEFAULT_KDF;
    this.migrations = opts.migrations ?? MIGRATIONS;
    this.beforeMigrate = opts.beforeMigrate ?? (async () => {});
    this.snapshots = new Snapshots(paths.snapshotsDir, this.clock);
  }

  state(): VaultState {
    if (this.session) return 'unlocked';
    return existsSync(this.paths.vaultFile) && existsSync(this.paths.keysFile) ? 'locked' : 'none';
  }

  create(passcode: string, recoveryCode: string): Promise<void> {
    return this.inTurn(async () => {
      assertPasscode(passcode);
      if (!RECOVERY_CODE_PATTERN.test(normalizeRecoveryCode(recoveryCode))) {
        throw new Error('The recovery code is not complete');
      }
      const { vaultFile, keysFile, userData } = this.paths;
      if (this.session || existsSync(vaultFile) || existsSync(keysFile)) {
        throw new Error('There is already a vault here');
      }
      await mkdir(userData, { recursive: true });
      const { keyFile, dataKey } = createKeyFile(passcode, recoveryCode, this.kdf);
      const db = await Db.create();
      try {
        migrate(db, this.migrations);
        await this.writeKeyFile(keyFile);
        await writeFileAtomic(vaultFile, encryptBytes(dataKey, db.export(), LABEL));
      } catch (error) {
        db.close();
        // Neither file was there before, so both are ours. One left behind would block another try.
        await bestEffort('Could not undo a failed setup', async () => {
          await rm(vaultFile, { force: true });
          await rm(keysFile, { force: true });
        });
        throw error;
      }
      this.open(dataKey, db);
    });
  }

  unlock(passcode: string): Promise<UnlockResult> {
    return this.inTurn(() => this.unlockNow(passcode));
  }

  unlockWithRecovery(recoveryCode: string, newPasscode: string): Promise<UnlockResult> {
    return this.inTurn(async () => {
      assertPasscode(newPasscode);
      const unwrapped = await attempt(() => {
        const keyFile = this.readKeyFile();
        return { keyFile, key: unlockWithRecoveryCode(keyFile, recoveryCode) };
      });
      if (!unwrapped.ok) return unwrapped;
      const { keyFile, key } = unwrapped.value;
      const savePasscode = () => this.writeKeyFile(rewrapPasscode(keyFile, key, newPasscode));
      if (this.session) {
        await savePasscode();
        return { ok: true };
      }
      const loaded = await this.load(key);
      if (!loaded.ok) {
        // With the new passcode saved, a snapshot can be restored with it.
        if (loaded.reason === 'corrupt') await savePasscode();
        return loaded;
      }
      await this.upgradeAndOpen(key, loaded.value, savePasscode);
      return { ok: true };
    });
  }

  /** Saves, then drops the key and the data. If the save fails it rejects and stays unlocked. */
  lock(): Promise<void> {
    if (this.locking) return this.locking;
    const locking = this.inTurn(() => this.lockNow());
    this.locking = locking;
    const done = () => {
      if (this.locking === locking) this.locking = undefined;
    };
    locking.then(done, done);
    return locking;
  }

  /** Returns false only for a wrong passcode. Throws IntegrityError if the keys file is damaged. */
  changePasscode(current: string, next: string): Promise<boolean> {
    return this.inTurn(async () => {
      assertPasscode(next);
      const keyFile = this.readKeyFile();
      const key = keyOrNothing(keyFile, current);
      if (!key) return false;
      await this.writeKeyFile(rewrapPasscode(keyFile, key, next));
      return true;
    });
  }

  /** Returns false only for a wrong passcode. Throws IntegrityError if the keys file is damaged. */
  verifyPasscode(passcode: string): boolean {
    return keyOrNothing(this.readKeyFile(), passcode) !== undefined;
  }

  read<T>(fn: (db: Db) => T): T {
    return fn(this.unlocked().db);
  }

  write<T>(fn: (db: Db) => T, tables: string[]): T {
    const { db, persistence } = this.unlocked();
    const result = db.transaction(() => fn(db));
    persistence.markDirty(() => db.export());
    this.announce(() => this.emit('changed', tables));
    return result;
  }

  async flush(): Promise<void> {
    await this.session?.persistence.flush();
  }

  recoverOptions(): Promise<SnapshotInfo[]> {
    return this.snapshots.list();
  }

  /** Puts a snapshot in place of the data file, which is kept under another name. */
  recoverFrom(snapshotId: string, passcode: string): Promise<UnlockResult> {
    return this.inTurn(async () => {
      if (this.session) throw new Error('Lock the vault before recovering from a snapshot');
      const snapshot = (await this.snapshots.list()).find((s) => s.id === snapshotId);
      if (!snapshot) throw new Error('That snapshot does not exist');
      const key = await attempt(() => unlockWithPasscode(this.readKeyFile(), passcode));
      if (!key.ok) return key;
      const loaded = await this.load(key.value, snapshot.path);
      if (!loaded.ok) return loaded;
      loaded.value.db.close();
      await this.keepDamagedFile();
      await writeFileAtomic(this.paths.vaultFile, loaded.value.encrypted);
      return this.unlockNow(passcode);
    });
  }

  /** Runs one step at a time, so that two can never each open a database. */
  private inTurn<T>(step: () => Promise<T>): Promise<T> {
    // A lock asked for after this step must lock again, not share one from before it.
    this.locking = undefined;
    const result = this.lastStep.then(step);
    this.lastStep = result.catch(() => {});
    return result;
  }

  private async unlockNow(passcode: string): Promise<UnlockResult> {
    const key = await attempt(() => unlockWithPasscode(this.readKeyFile(), passcode));
    if (!key.ok) return key;
    if (this.session) return { ok: true };
    const loaded = await this.load(key.value);
    if (!loaded.ok) return loaded;
    await this.upgradeAndOpen(key.value, loaded.value);
    return { ok: true };
  }

  private async lockNow(): Promise<void> {
    if (!this.session) return;
    const { key, db, persistence } = this.session;
    // A change can arrive during a flush. Nothing may be awaited between the last check and the drop.
    do await persistence.flush({ snapshot: true });
    while (persistence.pending);
    this.session = undefined;
    key.fill(0);
    db.close();
    this.announce(() => this.emit('state', 'locked'));
  }

  private load(key: Buffer, path = this.paths.vaultFile): Promise<Attempt<LoadedFile>> {
    return attempt(async () => {
      await this.cleanStaleTemps();
      const encrypted = await readFile(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        throw new IntegrityError('The data file is missing', { cause: error });
      });
      const db = await Db.open(decryptBytes(key, encrypted, LABEL));
      if (db.userVersion() > latestVersion(this.migrations)) {
        db.close();
        throw new NewerVersionError('The data was saved by a newer version of the app');
      }
      return { db, encrypted };
    });
  }

  /** `beforeOpen` runs once nothing about the data can fail any more. */
  private async upgradeAndOpen(
    key: Buffer,
    { db, encrypted }: LoadedFile,
    beforeOpen: () => Promise<void> = async () => {},
  ): Promise<void> {
    const outdated = db.userVersion() < latestVersion(this.migrations);
    try {
      if (outdated) {
        await this.beforeMigrate();
        await this.snapshots.maybeTake(encrypted, { force: true });
        migrate(db, this.migrations);
      }
      await beforeOpen();
    } catch (error) {
      db.close();
      throw error;
    }
    const { persistence } = this.open(key, db);
    if (outdated) {
      persistence.markDirty(() => db.export());
      // A failure has gone out as 'save-error' and is tried again, like any other save.
      await persistence.flush().catch(() => {});
    }
  }

  private open(key: Buffer, db: Db): Session {
    const persistence = new Persistence({
      vaultPath: this.paths.vaultFile,
      snapshots: this.snapshots,
      encrypt: (bytes) => encryptBytes(key, bytes, LABEL),
      onError: (error) => this.announce(() => this.emit('save-error', error)),
      onSaved: () => this.announce(() => this.emit('saved')),
    });
    const session = { key, db, persistence };
    this.session = session;
    this.announce(() => this.emit('state', 'unlocked'));
    return session;
  }

  private unlocked(): Session {
    if (!this.session) throw new VaultLockedError();
    return this.session;
  }

  // By the time anything is announced it has happened, so a faulty listener must not make it look failed.
  private announce(emit: () => void): void {
    try {
      emit();
    } catch (error) {
      console.error('A vault listener failed', error);
    }
  }

  private readKeyFile(): KeyFile {
    let text: string;
    try {
      text = readFileSync(this.paths.keysFile, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      if (existsSync(this.paths.vaultFile)) {
        throw new IntegrityError('The keys file is missing', { cause: error });
      }
      throw new Error('There is no vault here yet', { cause: error });
    }
    return parseKeyFile(text);
  }

  private writeKeyFile(keyFile: KeyFile): Promise<void> {
    return writeFileAtomic(this.paths.keysFile, Buffer.from(JSON.stringify(keyFile, null, 2)));
  }

  private async cleanStaleTemps(): Promise<void> {
    await bestEffort('Could not remove half-written files', async () => {
      await cleanStaleTemp(this.paths.vaultFile);
      await cleanStaleTemp(this.paths.keysFile);
      await this.snapshots.cleanStaleTemps();
    });
  }

  // Gives the file a second name instead of moving it. The snapshot then replaces it in one step,
  // so a crash in between cannot leave the app without a data file.
  private async keepDamagedFile(): Promise<void> {
    const { userData, vaultFile } = this.paths;
    if (!existsSync(vaultFile)) return;
    const nameAt = (time: number) =>
      join(userData, `vault.damaged-${new Date(time).toISOString().replace(/[-:.]/g, '')}.thdb`);
    let time = this.clock.now().getTime();
    while (existsSync(nameAt(time))) time++;
    await link(vaultFile, nameAt(time));
  }
}

function assertPasscode(passcode: string): void {
  // Counted in characters, so that one emoji does not count twice.
  if ([...passcode.normalize('NFC')].length < MIN_PASSCODE_LENGTH) {
    throw new Error(`The passcode needs at least ${MIN_PASSCODE_LENGTH} characters`);
  }
}

function keyOrNothing(keyFile: KeyFile, passcode: string): Buffer | undefined {
  try {
    return unlockWithPasscode(keyFile, passcode);
  } catch (error) {
    if (error instanceof WrongSecretError) return undefined;
    throw error;
  }
}

/** Turns the failures she can act on into a reason. Anything else is still thrown. */
async function attempt<T>(step: () => T | Promise<T>): Promise<Attempt<T>> {
  try {
    return { ok: true, value: await step() };
  } catch (error) {
    if (error instanceof WrongSecretError) return { ok: false, reason: 'wrong-passcode' };
    if (error instanceof IntegrityError) return { ok: false, reason: 'corrupt' };
    if (error instanceof NewerVersionError) return { ok: false, reason: 'newer-version' };
    throw error;
  }
}

async function bestEffort(message: string, step: () => Promise<void>): Promise<void> {
  try {
    await step();
  } catch (error) {
    console.error(message, error);
  }
}
