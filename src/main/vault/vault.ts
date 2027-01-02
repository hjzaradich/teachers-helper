import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { link, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { isLongEnough, MIN_PASSCODE_LENGTH } from '../../shared/passcode';
import type { UnlockResult, VaultState } from '../../shared/types';
import { assertEnvelope, decryptBytes, encryptBytes } from '../crypto/envelope';
import { IntegrityError, KeysUnusableError, WrongSecretError } from '../crypto/errors';
import {
  createKeyFile,
  DEFAULT_KDF,
  isWhole,
  parseKeyFile,
  recoveryIsIntact,
  rewrapPasscode,
  rewrapRecoveryCode,
  unlockWithPasscode,
  unlockWithRecoveryCode,
  type KdfParams,
  type KeyFile,
} from '../crypto/keyfile';
import { normalizeRecoveryCode, RECOVERY_CODE_PATTERN } from '../crypto/recovery-code';
import type { Paths } from '../paths';
import { cleanStaleTemp, removeFile, writeFileAtomic } from './atomic-write';
import { restartStrayClocks, whileAttachmentsHeld } from './attachments';
import { Db } from './db';
import { latestVersion, migrate, MIGRATIONS, NewerVersionError, type Migration } from './migrations';
import { Persistence } from './persistence';
import { damagedName, deleteSetAside, interruptedName, keptKeys } from './set-aside';
import { Snapshots, type Clock, type SnapshotInfo } from './snapshots';

const LABEL = 'vault';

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
  /**
   * Runs before an older data file is upgraded. It must not await lock, unlock, changePasscode or
   * any other queued step of the same vault: they wait for the unlock that is waiting for it.
   */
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
  /** As last saved, to put back if the file is damaged or deleted while unlocked. */
  keyFile: KeyFile;
  db: Db;
  persistence: Persistence;
}

/** A data file that has been read but not upgraded or put to use. */
interface LoadedFile {
  db: Db;
  encrypted: Buffer;
}

/** A keys file, and the data key that a secret of hers got out of it. */
interface Unwrapped {
  keyFile: KeyFile;
  key: Buffer;
}

type Attempt<T> = { ok: true; value: T } | Extract<UnlockResult, { ok: false }>;

type VaultFiles = Pick<Paths, 'vaultFile' | 'keysFile'>;
type SecretKind = 'passcode' | 'recovery-code';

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

  /**
   * For when there are keys for two states of the data: which of them are known not to open a file, as
   * it is now. Only when none is left is the file damaged.
   */
  private readonly misfits = new Set<string>();

  constructor(
    private readonly paths: Paths,
    opts: VaultOptions = {},
  ) {
    super();
    // Every feature listens for a lock, which is more than the ten that Node takes for a leak.
    this.setMaxListeners(50);
    this.clock = opts.clock ?? { now: () => new Date() };
    this.kdf = opts.kdf ?? DEFAULT_KDF;
    this.migrations = opts.migrations ?? MIGRATIONS;
    this.beforeMigrate = opts.beforeMigrate ?? (async () => {});
    this.snapshots = new Snapshots(paths.snapshotsDir, this.clock);
  }

  state(): VaultState {
    if (this.session) return 'unlocked';
    if (existsSync(this.paths.vaultFile)) return 'locked';
    // Without the data file, keys alone are a setup that was interrupted, unless there are snapshots to restore.
    return this.anyKeysFile() && this.snapshots.mayExist() ? 'locked' : 'none';
  }

  create(passcode: string, recoveryCode: string): Promise<void> {
    return this.inTurn(async () => {
      assertPasscode(passcode);
      assertRecoveryCode(recoveryCode);
      const { vaultFile, keysFile, keysCopyFile, userData } = this.paths;
      if (this.state() !== 'none') throw new Error('There is already a vault here');
      await mkdir(userData, { recursive: true });
      // Left by an interrupted setup. They are kept, in case they are ever wanted, but out of the way:
      // none may ever be used with the new data.
      for (const old of [keysCopyFile, ...this.waitingKeys(), keysFile]) await this.setKeysAside(old);
      const { keyFile, dataKey } = createKeyFile(passcode, recoveryCode, this.kdf);
      const db = await Db.create();
      try {
        migrate(db, this.migrations);
        await this.writeKeyFile(keysFile, keyFile);
        await writeFileAtomic(vaultFile, seal(dataKey, db));
      } catch (error) {
        db.close();
        // Neither file was there by now, so both are ours. A data file left behind would block another try.
        await bestEffort('Could not undo a failed setup', async () => {
          await rm(vaultFile, { force: true });
          await rm(keysFile, { force: true });
        });
        throw error;
      }
      await this.writeKeysCopy(keyFile);
      this.open(dataKey, keyFile, db);
    });
  }

  unlock(passcode: string): Promise<UnlockResult> {
    return this.inTurn(() => this.unlockNow(passcode));
  }

  unlockWithRecovery(recoveryCode: string, newPasscode: string): Promise<UnlockResult> {
    return this.inTurn(async () => {
      assertPasscode(newPasscode);
      const { session } = this;
      if (session) {
        const unwrapped = await attempt(() => this.withCode(session.keyFile, recoveryCode));
        if (!unwrapped.ok) return unwrapped;
        const { keyFile, key } = unwrapped.value;
        const updated = rewrapPasscode(keyFile, key, newPasscode);
        key.fill(0);
        await this.replaceKeyFile(keyFile, updated, { inUse: true });
        session.keyFile = updated;
        return { ok: true };
      }
      const opened = await this.openWith((keyFile) => this.withCode(keyFile, recoveryCode), {
        // With the new passcode saved, a snapshot can be restored with it.
        onDamaged: async ({ keyFile, key }) => {
          const updated = rewrapPasscode(keyFile, key, newPasscode);
          const waiting = this.waitingKeys().find((path) => this.holds(path, keyFile));
          // The first file then holds other keys, which may still be needed.
          if (waiting && !this.holds(this.paths.keysFile, keyFile)) await this.writeKeyFile(waiting, updated);
          else await this.replaceKeyFile(keyFile, updated, { inUse: false });
        },
      });
      if (!opened.ok) return opened;
      const { keyFile, key, loaded } = opened.value;
      await this.upgradeAndOpen(key, keyFile, loaded, rewrapPasscode(keyFile, key, newPasscode));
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

  /** Returns false only for a wrong passcode. Throws KeysUnusableError if neither keys file can be used. */
  changePasscode(current: string, next: string): Promise<boolean> {
    return this.inTurn(async () => {
      assertPasscode(next);
      return this.rewrapNow(current, (keyFile, key) => rewrapPasscode(keyFile, key, next));
    });
  }

  /**
   * The old code then only opens backups made before this. Returns false only for a wrong passcode.
   * Throws VaultLockedError if a lock came first: she would not be told that her old code is gone.
   */
  changeRecoveryCode(passcode: string, recoveryCode: string): Promise<boolean> {
    return this.inTurn(async () => {
      assertRecoveryCode(recoveryCode);
      this.unlocked();
      return this.rewrapNow(passcode, (keyFile, key) => rewrapRecoveryCode(keyFile, key, recoveryCode));
    });
  }

  /**
   * Gives the data a new key, a new passcode and a new recovery code. What the old ones open, which is
   * every backup made before, then holds nothing that is saved from now on. Returns false only for a
   * wrong passcode. If it rejects, the old passcode and code still count.
   */
  renewKeys(current: string, next: string, recoveryCode: string): Promise<boolean> {
    return this.inTurn(async () => {
      assertPasscode(next);
      assertRecoveryCode(recoveryCode);
      const session = this.unlocked();
      if (next.normalize('NFC') === current.normalize('NFC')) throw new Error('The new passcode is the old one');
      const { vaultFile, keysFile, keysNextFile } = this.paths;
      if (!fits(session.keyFile, current)) return false;
      // Until the data file is replaced, the old keys on the disk must open what is on the disk.
      await this.repairFiles(session);
      await session.persistence.flush();
      const { keyFile, dataKey } = createKeyFile(next, recoveryCode, this.kdf);
      try {
        await this.writeKeyFile(keysNextFile, keyFile);
        if (!this.holds(keysNextFile, keyFile)) throw new Error('The new keys were not written as they are');
        await session.persistence.alone(() => this.replaceDataFile(session, dataKey, keyFile));
      } catch (error) {
        dataKey.fill(0);
        // Not if the data file cannot be read: it might be the new one.
        if (await this.dataFileOpensWith(session.key)) {
          await bestEffort('New keys that are not used could not be removed', () => removeFile(keysNextFile));
        }
        throw error;
      }
      // The new passcode counts from here on, so nothing below may make the change look failed. What
      // does not work is done by the next lock or unlock, which finds the keys still waiting.
      await bestEffort('The change of keys could not be finished yet', async () => {
        await this.writeKeyFile(keysFile, keyFile);
        await this.writeKeysCopy(keyFile);
        await this.snapshots.maybeTake(await readFile(vaultFile), { force: true });
        await this.endKeyChange(session.key, keyFile);
      });
      return true;
    });
  }

  /** Returns false only for a wrong passcode. Throws KeysUnusableError if neither keys file can be used. */
  verifyPasscode(passcode: string): boolean {
    return fits(this.readKeyFile(), passcode);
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

  /**
   * Saves everything and repairs both files, so that they can be copied. 'behind' means that the files
   * are good but lack the latest changes. While locked there is nothing to save or compare with.
   */
  async saveForCopy(): Promise<'saved' | 'behind' | 'unusable'> {
    // Not queued while locked: the backup before an upgrade runs in the middle of an unlock.
    if (!this.session) return 'saved';
    return this.inTurn(async () => {
      if (!this.session) return 'saved';
      const { key, keyFile, persistence } = this.session;
      try {
        await this.repairFiles(this.session);
        await persistence.flush();
        return 'saved';
      } catch (error) {
        console.error('The data could not be saved before a backup', error);
        return this.holds(this.paths.keysFile, keyFile) && (await this.dataFileOpensWith(key)) ? 'behind' : 'unusable';
      }
    });
  }

  recoverOptions(): Promise<SnapshotInfo[]> {
    return this.snapshots.list();
  }

  /**
   * For after data was deleted on purpose: removes the snapshots, which still hold it, and takes one
   * of the data as it is now. Removes none if that cannot be saved first.
   */
  renewSnapshots(): Promise<void> {
    return this.inTurn(async () => {
      await this.unlocked().persistence.flush();
      await this.snapshots.clear();
      await this.snapshots.maybeTake(await readFile(this.paths.vaultFile), { force: true });
    });
  }

  /**
   * Deletes what older steps left beside the data, and which still opens with the keys of its time: the
   * copies from before a restore, damaged data files and unused keys. Not before the data is known to be
   * safe on the disk, as one of them could be the last good copy.
   */
  removeSetAside(): Promise<void> {
    return this.inTurn(async () => {
      const session = this.unlocked();
      await this.repairFiles(session);
      await session.persistence.flush();
      if (!(await this.dataFileOpensWith(session.key))) throw new Error('The data file cannot be read back');
      await deleteSetAside(this.paths.userData);
    });
  }

  /** True while locked after a change of keys or a restore that was cut short: two secrets may be in question. */
  hasUnfinishedChange(): boolean {
    return this.state() === 'locked' && this.waitingKeys().length > 0;
  }

  /** Puts a snapshot in place of the data file, which is kept under another name. */
  recoverFrom(snapshotId: string, passcode: string): Promise<UnlockResult> {
    return this.inTurn(async () => {
      if (this.session) throw new Error('Lock the vault before recovering from a snapshot');
      const snapshot = (await this.snapshots.list()).find((s) => s.id === snapshotId);
      if (!snapshot) throw new Error('That snapshot does not exist');
      const opened = await this.openWith(withPasscode(passcode), { path: snapshot.path });
      if (!opened.ok) return opened;
      const { key, loaded } = opened.value;
      key.fill(0);
      loaded.db.close();
      await this.keepDamagedFile();
      const { attachmentsDir, vaultFile } = this.paths;
      await whileAttachmentsHeld(attachmentsDir, async () => {
        // The snapshot may not know the newest samples. First, so that no crash leaves them to a sweep.
        await restartStrayClocks(attachmentsDir, this.clock.now());
        await writeFileAtomic(vaultFile, loaded.encrypted);
      });
      return this.unlockNow(passcode);
    });
  }

  /** Tries a passcode or recovery code on another copy of the two files. Nothing is changed or opened. */
  async opensWith(files: VaultFiles, secret: string): Promise<Attempt<SecretKind>> {
    const unwrapped = await attempt(async () => {
      const keyFile = parseKeyFile((await readOrIntegrityError(files.keysFile)).toString());
      return unlockWithEither(keyFile, secret);
    });
    if (!unwrapped.ok) return unwrapped;
    const { key, kind } = unwrapped.value;
    const loaded = await attempt(() => this.openFile(key, files.vaultFile));
    key.fill(0);
    if (!loaded.ok) return loaded;
    loaded.value.db.close();
    return { ok: true, value: kind };
  }

  /** Runs a step that replaces the vault's files. Nothing can unlock the vault until it has ended. */
  whileLocked<T>(step: () => Promise<T>): Promise<T> {
    return this.inTurn(async () => {
      if (this.session) throw new Error('Lock the vault before replacing its files');
      return step();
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
    if (this.session) return this.verifyPasscode(passcode) ? { ok: true } : { ok: false, reason: 'wrong-passcode' };
    const opened = await this.openWith(withPasscode(passcode));
    if (!opened.ok) return opened;
    const { keyFile, key, loaded } = opened.value;
    await this.upgradeAndOpen(key, this.withRecovery(keyFile, key, passcode), loaded);
    return { ok: true };
  }

  /**
   * Opens a file with her secret. After a change of keys or a restore that was cut short there are keys for two
   * states of the data, and only the file itself can say which of them count. So a secret that fits keys
   * which do not open it is a wrong one, unless no keys here open it: then it is damaged, and
   * `onDamaged` gets what the secret fits.
   */
  private async openWith(
    unwrap: (keyFile: KeyFile) => Unwrapped,
    { path = this.paths.vaultFile, onDamaged }: { path?: string; onDamaged?(fitting: Unwrapped): Promise<void> } = {},
  ): Promise<Attempt<Unwrapped & { loaded: LoadedFile }>> {
    const found = await attempt(() => this.keyFiles());
    if (!found.ok) return found;
    const fitting: Unwrapped[] = [];
    try {
      for (const candidate of found.value) {
        const unwrapped = await attempt(() => unwrap(candidate));
        if (!unwrapped.ok) {
          if (unwrapped.reason !== 'wrong-passcode') return unwrapped;
          continue;
        }
        const loaded = await this.load(unwrapped.value.key, path);
        if (loaded.ok) return { ok: true, value: { ...unwrapped.value, loaded: loaded.value } };
        fitting.push(unwrapped.value);
        if (loaded.reason !== 'corrupt') return loaded;
        this.misfits.add(await misfit(candidate, path));
      }
      const [first] = fitting;
      if (!first || !(await this.isDamaged(found.value, path))) return { ok: false, reason: 'wrong-passcode' };
      await onDamaged?.(first);
      return { ok: false, reason: 'corrupt' };
    } finally {
      for (const { key } of fitting) key.fill(0);
    }
  }

  /** True if the file is not one of ours, or if none of these keys open it, as far as they were tried. */
  private async isDamaged(keyFiles: KeyFile[], path: string): Promise<boolean> {
    try {
      assertEnvelope(await readFile(path));
    } catch {
      return true;
    }
    for (const keyFile of keyFiles) if (!this.misfits.has(await misfit(keyFile, path))) return false;
    return true;
  }

  /** Saves the keys file that `rewrap` makes, or returns false for a wrong passcode. */
  private async rewrapNow(passcode: string, rewrap: (keyFile: KeyFile, key: Buffer) => KeyFile): Promise<boolean> {
    const keyFile = this.readKeyFile();
    const key = keyOrNothing(() => unlockWithPasscode(keyFile, passcode));
    if (!key) return false;
    const updated = rewrap(keyFile, key);
    key.fill(0);
    await this.replaceKeyFile(keyFile, updated, { inUse: this.session !== undefined });
    // A lock puts back what the session holds, which must not be the old keys.
    if (this.session) this.session.keyFile = updated;
    return true;
  }

  private async lockNow(): Promise<void> {
    if (!this.session) return;
    const { db, persistence } = this.session;
    // Dropping the session drops the last good copy of both files, so make sure they can be opened again.
    await this.repairFiles(this.session);
    // A change can arrive during a flush. Nothing may be awaited between the last check and the drop.
    do await persistence.flush({ snapshot: true });
    while (persistence.pending);
    this.session.key.fill(0);
    this.session = undefined;
    db.close();
    this.announce(() => this.emit('state', 'locked'));
  }

  /** Puts back what was damaged or deleted since it was saved. The data file follows at the next flush. */
  private async repairFiles({ key, keyFile, db, persistence }: Session): Promise<void> {
    await mkdir(this.paths.userData, { recursive: true });
    await this.putKeysRight(keyFile);
    if (!(await this.dataFileOpensWith(key))) return persistence.markDirty(() => db.export());
    await bestEffort('The change of keys could not be finished yet', () => this.endKeyChange(key, keyFile));
  }

  /**
   * Puts the data under the new key, and the session with it. The new keys must be on the disk. If it
   * rejects, the session still has the old key, and so has every later save.
   */
  private async replaceDataFile(session: Session, key: Buffer, keyFile: KeyFile): Promise<void> {
    const { db, persistence, key: old } = session;
    let problem: unknown;
    try {
      await writeFileAtomic(this.paths.vaultFile, seal(key, db));
    } catch (error) {
      problem = error;
    }
    // A write can fail after it has replaced the file, so only the file itself can tell.
    if (!(await this.dataFileOpensWith(key))) {
      if (!(await this.dataFileOpensWith(old))) persistence.markDirty(() => db.export());
      throw problem ?? new Error('The data file does not hold what was written');
    }
    if (problem) console.error('The data file was replaced, but perhaps not flushed', problem);
    session.key = key;
    session.keyFile = keyFile;
    old.fill(0);
  }

  /**
   * Ends a change of keys that is done or that was cut short: the waiting keys go, once the first file
   * has the keys that open the data. If they are for the same data, the snapshots from before go too.
   */
  private async endKeyChange(key: Buffer, keyFile: KeyFile): Promise<void> {
    const { keysFile, keysNextFile } = this.paths;
    const waiting = this.waitingKeys();
    if (waiting.length === 0) return;
    if (!this.holds(keysFile, keyFile) || !(await this.dataFileOpensWith(key))) return;
    for (const path of waiting) {
      const keys = readIfWhole(path);
      if (!keys || !recoveryIsIntact(keys, key)) {
        // Keys for other data: the change stopped before the data was replaced, or the restore after it.
        await this.setKeysAside(path);
        continue;
      }
      if (path === keysNextFile) await this.snapshots.clear((encrypted) => opens(key, encrypted));
      await removeFile(path);
    }
  }

  /** The keys that a change of keys or a restore has left beside the first file, if it was cut short. */
  private waitingKeys(): string[] {
    const { keysNextFile, userData } = this.paths;
    return [...(existsSync(keysNextFile) ? [keysNextFile] : []), ...keptKeys(userData)];
  }

  /** Nothing uses them any more, but keys are never deleted while something might need them. */
  private async setKeysAside(path: string): Promise<void> {
    if (existsSync(path)) await rename(path, interruptedName(this.paths.userData, this.clock.now()));
  }

  /** True if this file, the keys file or its copy, holds exactly these keys. */
  private holds(path: string, keyFile: KeyFile): boolean {
    try {
      return isDeepStrictEqual(parseKeyFile(readFileSync(path, 'utf8')), keyFile);
    } catch {
      return false;
    }
  }

  private async dataFileOpensWith(key: Buffer): Promise<boolean> {
    try {
      return opens(key, await readFile(this.paths.vaultFile));
    } catch {
      return false;
    }
  }

  private load(key: Buffer, path = this.paths.vaultFile): Promise<Attempt<LoadedFile>> {
    return attempt(async () => {
      await this.cleanStaleTemps();
      return this.openFile(key, path);
    });
  }

  private async openFile(key: Buffer, path: string): Promise<LoadedFile> {
    const encrypted = await readOrIntegrityError(path);
    const plain = decryptBytes(key, encrypted, LABEL);
    const db = await Db.open(plain).finally(() => plain.fill(0));
    if (db.userVersion() > latestVersion(this.migrations)) {
      db.close();
      throw new NewerVersionError('The data was saved by a newer version of the app');
    }
    return { db, encrypted };
  }

  /**
   * `keyFile` is the one that opened the data. `updated`, if it is another, replaces it once nothing
   * about the data can fail any more.
   */
  private async upgradeAndOpen(
    key: Buffer,
    keyFile: KeyFile,
    { db, encrypted }: LoadedFile,
    updated = keyFile,
  ): Promise<void> {
    const outdated = db.userVersion() < latestVersion(this.migrations);
    // Before an upgrade, because the backup that it makes copies the keys file. A lock tries again.
    await bestEffort('The keys files could not be put right', async () => {
      await this.putKeysRight(keyFile);
      await this.endKeyChange(key, keyFile);
    });
    try {
      if (outdated) {
        await this.beforeMigrate();
        await this.snapshots.maybeTake(encrypted, { force: true });
        migrate(db, this.migrations);
      }
      if (updated !== keyFile) await this.replaceKeyFile(keyFile, updated, { inUse: true });
    } catch (error) {
      db.close();
      key.fill(0);
      throw error;
    }
    const { persistence } = this.open(key, updated, db);
    if (outdated) {
      persistence.markDirty(() => db.export());
      // A failure has gone out as 'save-error' and is tried again, like any other save.
      await persistence.flush().catch(() => {});
    }
  }

  private open(key: Buffer, keyFile: KeyFile, db: Db): Session {
    const persistence = new Persistence({
      vaultPath: this.paths.vaultFile,
      snapshots: this.snapshots,
      // The key it has by then: it can change while a save waits.
      encrypt: (bytes) => sealBytes(session.key, bytes),
      onError: (error) => this.announce(() => this.emit('save-error', error)),
      onSaved: () => this.announce(() => this.emit('saved')),
    });
    const session: Session = { key, keyFile, db, persistence };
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
    if (this.session) return this.session.keyFile;
    if (!existsSync(this.paths.vaultFile) && !this.anyKeysFile()) throw new Error('There is no vault here yet');
    let problem: unknown;
    // The copy only counts when the first cannot be used.
    for (const path of [this.paths.keysFile, this.paths.keysCopyFile]) {
      try {
        const keyFile = parseKeyFile(readFileSync(path, 'utf8'));
        if (isWhole(keyFile)) return keyFile;
      } catch (error) {
        problem ??= error;
      }
    }
    throw new KeysUnusableError('Neither keys file can be used', { cause: problem });
  }

  /** True if her recovery code is known not to open the data any more. A new one puts that right. */
  recoveryCodeBroken(): boolean {
    return this.session !== undefined && !recoveryIsIntact(this.session.keyFile, this.session.key);
  }

  /** The keys to try on a file: one set, or more after a change of keys or a restore that was cut short. */
  private keyFiles(): KeyFile[] {
    const isThere = (keyFile: KeyFile | undefined) => keyFile !== undefined;
    const waiting = this.waitingKeys().map(readIfWhole).filter(isThere);
    if (waiting.length === 0) return [this.readKeyFile()];
    // The copy as well, which then can be the only one left of the old keys.
    const { keysFile, keysCopyFile } = this.paths;
    const found = [...[keysFile, keysCopyFile].map(readIfWhole).filter(isThere), ...waiting];
    return found.filter((keyFile, at) => found.findIndex((other) => isDeepStrictEqual(other, keyFile)) === at);
  }

  /** The other files that were made for the same recovery code as `keyFile`. An outdated one was not. */
  private copiesOf({ recoveryCheck }: KeyFile): KeyFile[] {
    if (recoveryCheck === undefined) return [];
    return [this.paths.keysCopyFile, ...this.waitingKeys()].flatMap((path) => {
      const copy = readIfWhole(path);
      return copy?.recoveryCheck === recoveryCheck ? [copy] : [];
    });
  }

  /** Gives a copy only if the recovery code opens that one and `keyFile` turns out to be damaged. */
  private withCode(keyFile: KeyFile, recoveryCode: string): Unwrapped {
    try {
      return { keyFile, key: unlockWithRecoveryCode(keyFile, recoveryCode) };
    } catch (error) {
      if (!(error instanceof WrongSecretError)) throw error;
      for (const copy of this.copiesOf(keyFile)) {
        const key = keyOrNothing(() => unlockWithRecoveryCode(copy, recoveryCode));
        if (key && recoveryIsIntact(copy, key) && !recoveryIsIntact(keyFile, key)) return { keyFile: copy, key };
      }
      throw error;
    }
  }

  /**
   * The same keys file, or a copy if only that one still opens with the recovery code. The passcode
   * must open it too, so neither an old passcode nor an old code is ever brought back.
   */
  private withRecovery(keyFile: KeyFile, key: Buffer, passcode: string): KeyFile {
    if (recoveryIsIntact(keyFile, key)) return keyFile;
    for (const copy of this.copiesOf(keyFile)) {
      const same = keyOrNothing(() => unlockWithPasscode(copy, passcode))?.equals(key);
      if (same && recoveryIsIntact(copy, key)) return copy;
    }
    console.error('The recovery code no longer opens the data');
    return keyFile;
  }

  private anyKeysFile(): boolean {
    const { keysFile, keysCopyFile } = this.paths;
    return [keysFile, keysCopyFile].some((path) => existsSync(path)) || this.waitingKeys().length > 0;
  }

  /**
   * Puts new keys in place of the current ones. At every moment there is a good keys file, and there
   * is never a copy that is older than it: an old passcode could still open the data through that.
   * `inUse` means that the current ones are known to open the data. Keys left waiting are then not needed.
   */
  private async replaceKeyFile(current: KeyFile, updated: KeyFile, { inUse }: { inUse: boolean }): Promise<void> {
    const { keysFile, keysCopyFile } = this.paths;
    // The copy can be the only good one, and is about to go.
    if (!this.holds(keysFile, current)) await this.writeKeyFile(keysFile, current);
    await removeFile(keysCopyFile);
    if (inUse) for (const path of this.waitingKeys()) await removeFile(path);
    try {
      await this.writeKeyFile(keysFile, updated);
    } catch (error) {
      // A write can fail after it has replaced the file. The new keys then count.
      if (!this.holds(keysFile, updated)) {
        await this.writeKeysCopy(current);
        throw error;
      }
      console.error('The keys file was replaced, but perhaps not flushed', error);
    }
    await this.writeKeysCopy(updated);
  }

  /** Makes both files hold these keys. Rejects only if the first cannot. */
  private async putKeysRight(keyFile: KeyFile): Promise<void> {
    await this.writeKeysCopy(keyFile);
    if (!this.holds(this.paths.keysFile, keyFile)) await this.writeKeyFile(this.paths.keysFile, keyFile);
  }

  /** Never rejects: the first file is enough, and every unlock, backup and lock tries this again. */
  private async writeKeysCopy(keyFile: KeyFile): Promise<void> {
    const { keysCopyFile } = this.paths;
    if (this.holds(keysCopyFile, keyFile)) return;
    await bestEffort('The copy of the keys file could not be written', () => this.writeKeyFile(keysCopyFile, keyFile));
    if (this.holds(keysCopyFile, keyFile)) return;
    await bestEffort('An outdated copy of the keys file could not be removed', () => removeFile(keysCopyFile));
  }

  private writeKeyFile(path: string, keyFile: KeyFile): Promise<void> {
    return writeFileAtomic(path, Buffer.from(JSON.stringify(keyFile, null, 2)));
  }

  private async cleanStaleTemps(): Promise<void> {
    await bestEffort('Could not remove half-written files', async () => {
      await cleanStaleTemp(this.paths.vaultFile);
      await cleanStaleTemp(this.paths.keysFile);
      await cleanStaleTemp(this.paths.keysCopyFile);
      await cleanStaleTemp(this.paths.keysNextFile);
      await this.snapshots.cleanStaleTemps();
    });
  }

  // Gives the file a second name instead of moving it. The snapshot then replaces it in one step,
  // so a crash in between cannot leave the app without a data file.
  private async keepDamagedFile(): Promise<void> {
    const { vaultFile } = this.paths;
    if (!existsSync(vaultFile)) return;
    const keptAs = damagedName(this.paths.userData, this.clock.now());
    try {
      await link(vaultFile, keptAs);
    } catch {
      // Not every disk allows a second name. If this was some other failure, the copy fails too.
      await writeFileAtomic(keptAs, await readFile(vaultFile));
    }
  }
}

function assertPasscode(passcode: string): void {
  if (!isLongEnough(passcode)) {
    throw new Error(`The passcode needs at least ${MIN_PASSCODE_LENGTH} characters`);
  }
}

function assertRecoveryCode(recoveryCode: string): void {
  if (!RECOVERY_CODE_PATTERN.test(normalizeRecoveryCode(recoveryCode))) {
    throw new Error('The recovery code is not complete');
  }
}

const withPasscode =
  (passcode: string) =>
  (keyFile: KeyFile): Unwrapped => ({ keyFile, key: unlockWithPasscode(keyFile, passcode) });

/** Encrypts and clears the plain bytes. */
function sealBytes(key: Buffer, plain: Uint8Array): Buffer {
  try {
    return encryptBytes(key, plain, LABEL);
  } finally {
    plain.fill(0);
  }
}

const seal = (key: Buffer, db: Db): Buffer => sealBytes(key, db.export());

function opens(key: Buffer, encrypted: Buffer): boolean {
  try {
    decryptBytes(key, encrypted, LABEL).fill(0);
    return true;
  } catch {
    return false;
  }
}

function readIfWhole(path: string): KeyFile | undefined {
  try {
    const keyFile = parseKeyFile(readFileSync(path, 'utf8'));
    return isWhole(keyFile) ? keyFile : undefined;
  } catch {
    return undefined;
  }
}

/** Says that these keys do not open this file, as long as both are as they are. */
async function misfit(keyFile: KeyFile, path: string): Promise<string> {
  const bytes = await readFile(path).catch(() => Buffer.alloc(0));
  return createHash('sha256').update(JSON.stringify(keyFile)).update(bytes).digest('hex');
}

function fits(keyFile: KeyFile, passcode: string): boolean {
  const key = keyOrNothing(() => unlockWithPasscode(keyFile, passcode));
  key?.fill(0);
  return key !== undefined;
}

function keyOrNothing(unwrap: () => Buffer): Buffer | undefined {
  try {
    return unwrap();
  } catch (error) {
    if (error instanceof WrongSecretError) return undefined;
    throw error;
  }
}

function unlockWithEither(keyFile: KeyFile, secret: string): { key: Buffer; kind: SecretKind } {
  try {
    return { key: unlockWithPasscode(keyFile, secret), kind: 'passcode' };
  } catch (error) {
    const maybeCode = RECOVERY_CODE_PATTERN.test(normalizeRecoveryCode(secret));
    if (!(error instanceof WrongSecretError) || !maybeCode) throw error;
    return { key: unlockWithRecoveryCode(keyFile, secret), kind: 'recovery-code' };
  }
}

async function readOrIntegrityError(path: string): Promise<Buffer> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new IntegrityError('A data file is missing', { cause: error });
  }
}

/** Turns the failures she can act on into a reason. Anything else is still thrown. */
async function attempt<T>(step: () => T | Promise<T>): Promise<Attempt<T>> {
  try {
    return { ok: true, value: await step() };
  } catch (error) {
    if (error instanceof WrongSecretError) return { ok: false, reason: 'wrong-passcode' };
    if (error instanceof KeysUnusableError) return { ok: false, reason: 'keys-unusable' };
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
