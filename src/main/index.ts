import { app, Menu, powerMonitor, session, type BrowserWindow } from 'electron';
import path from 'node:path';
import { atMost } from './at-most';
import { DayWatch } from './day';
import type { FeatureContext } from './features/context';
import { registerLabs } from './features/labs';
import { registerLibrary } from './features/library';
import { registerToday } from './features/today';
import { registerBackupHandlers, type BackUpNowResult } from './ipc/handlers/backup';
import { registerExportHandlers } from './ipc/handlers/export';
import { registerSettingsHandlers } from './ipc/handlers/settings';
import { registerTaskHandlers } from './ipc/handlers/tasks';
import { registerVaultHandlers } from './ipc/handlers/vault';
import { broadcast, configureIpc } from './ipc/register';
import { resolvePaths } from './paths';
import { Printer } from './printing/printer';
import { registerAppScheme, serveAppBundle } from './security/app-protocol';
import { AutoLock } from './security/auto-lock';
import { installNetworkBlock, restrictChromiumNetworking } from './security/network-block';
import { SettingsStore } from './settings';
import { idleSecondsOverride, nowOverride, onPrintSample, onSetNow, testHooks, testMigrations } from './test-hooks';
import { BACKUP_LIMIT_MS, Backups, type BackupReason } from './vault/backup';
import { Vault } from './vault/vault';
import { buildAppMenu } from './windows/app-menu';
import { bringForward, createMainWindow, hideWindow } from './windows/main-window';
import { createTray } from './windows/tray';

const NOT_SAVED = "Your latest changes are not saved yet. Teacher's Helper will keep trying.";
const NOT_LOCKED = 'It did not lock, so your data is still open.';
const NOT_CLOSED = 'It did not close, so that nothing is lost.';
const CANNOT_SAVE = 'There was no backup, because your data could not be saved on this computer first.';
const NO_BACKUP = 'The backup did not work. Check the backup folder in Settings.';

// A quit that takes longer than this goes on with the window hidden.
const HIDE_AFTER_MS = 500;

let mainWindow: BrowserWindow | null = null;

// True from the first request to quit, unless the quit has to be called off.
let quitting = false;

// True once the data is saved and locked for a quit. Until then, closing the window only hides it.
let readyToQuit = false;

// Why the last save failed, until one works.
let saveError: Error | null = null;

// True from a lock that failed for another reason, such as the keys file, until a lock works.
let lockFailed = false;

// What she asked for that did not happen because of it, until everything is saved.
let refused: string | null = null;

// Both must happen before the app is ready.
registerAppScheme();
restrictChromiumNetworking();

// No window is made until pages can be served and the network is shut.
const ready = app.whenReady().then(() => {
  serveAppBundle(path.join(__dirname, '../renderer'));
  installNetworkBlock(session.defaultSession);
});

// Brings the window forward, making it first if there is none.
async function showMainWindow(settings: SettingsStore, backups: Backups) {
  await ready;
  if (mainWindow) return bringForward(mainWindow);
  mainWindow = createMainWindow({ settings, mayClose: () => readyToQuit });
  mainWindow.on('closed', () => (mainWindow = null));
  // A page that loads after a failed save was not there to be told.
  mainWindow.webContents.on('did-finish-load', () => {
    if (saveError || lockFailed) tellSaveStatus();
    if (backups.status().lastError) tellBackupFailed();
  });
}

function start() {
  // Opens nothing yet: no file or folder is made until first run is finished.
  const paths = resolvePaths(app.getPath('userData'), process.env.TH_DOCUMENTS_DIR || app.getPath('documents'));
  const settings = new SettingsStore(paths.settingsFile, {
    libraryDir: paths.defaultLibraryDir,
    backupDir: paths.defaultBackupDir,
    handoffDir: paths.defaultHandoffDir,
    autoLockMinutes: 15,
    shortcut: 'Control+Alt+N',
    windowBounds: null,
    reminderTime: '07:30',
  });
  const clock = { now: () => nowOverride() ?? new Date() };
  const backups = new Backups({
    paths,
    getBackupDir: () => settings.get().backupDir,
    clock,
    appVersion: app.getVersion(),
  });
  const vault: Vault = new Vault(paths, {
    clock,
    migrations: testMigrations(),
    // A snapshot is taken as well, so a backup that fails or hangs does not stop the upgrade.
    beforeMigrate: async () => void (await atMost(BACKUP_LIMIT_MS, backUp('pre-migration'))),
  });
  const { backUp, hasNewChanges, backupDirChosen, finishBackups, holdQuit } = keepBackups(vault, backups);

  const open = () => {
    // Locked for a quit: the window still shows what was open, and is about to go.
    if (quitting && vault.state() !== 'unlocked') return;
    void showMainWindow(settings, backups);
  };
  const quit = () => app.quit();
  // What the button, the search box, the menu and the menu bar item all do.
  const lock = async () => {
    if (!(await lockVault(vault))) open();
  };

  const isUnlocked = () => vault.state() === 'unlocked';
  const days = new DayWatch({ now: clock.now, isUnlocked });
  onSetNow(() => days.look());

  configureIpc({ isUnlocked });
  registerVaultHandlers(vault, lock);
  registerSettingsHandlers(settings, backupDirChosen);
  registerTaskHandlers(vault, clock);
  registerExportHandlers(vault, holdQuit);
  registerBackupHandlers({
    vault,
    backups,
    settings,
    backUpNow: () => backUp('manual'),
    hasNewChanges,
    lock: () => lockVault(vault),
    isQuitting: () => quitting,
    holdQuit,
  });
  const printer = new Printer({ mainWindow: () => mainWindow, holdQuit });
  onPrintSample((doc) => printer.output(doc, 'file'));
  const features: FeatureContext = {
    vault,
    settings,
    clock,
    paths,
    printer,
    backups,
    onDay: (fn) => days.onDay(fn),
    mainWindow: () => mainWindow,
    openMainWindow: open,
  };
  registerToday(features);
  registerLibrary(features);
  registerLabs(features);
  tellWindows(vault, days);
  days.start();
  app.on('will-quit', () => days.stop());
  lockBeforeQuitting(vault, backups, open, finishBackups);
  void ready.then(() => {
    lockWhenAway(vault, settings);
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildAppMenu({ lock, quit })));
    vault.on('state', createTray(trayIconFile(), vault.state(), { open, lock, quit }));
  });
  app.on('second-instance', open);
  app.on('activate', open); // a click on the Dock icon
  open();
}

function trayIconFile(): string {
  return path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, '../../resources'), 'trayTemplate.png');
}

// Passes what happens to the data on to every window.
function tellWindows(vault: Vault, days: DayWatch) {
  vault.on('state', (state) => {
    // First, so that no screen is drawn without what starts on this day.
    if (state === 'unlocked') days.unlocked();
    if (state === 'locked') {
      saveError = null;
      lockFailed = false;
      tellSaveStatus();
    }
    // A quit locks first. The unlock screen must not flash up just before the window goes.
    if (quitting && state === 'locked') return;
    broadcast('vault:state', { state });
  });
  vault.on('changed', (tables) => broadcast('data:changed', { tables }));
  vault.on('save-error', (error) => {
    console.error('The data file could not be saved', error);
    saveError = error;
    tellSaveStatus();
  });
  vault.on('saved', () => {
    saveError = null;
    tellSaveStatus();
  });
}

function tellSaveStatus() {
  if (saveError || lockFailed) {
    broadcast('save:error', { message: refused ? `${NOT_SAVED} ${refused}` : NOT_SAVED });
  } else {
    refused = null;
    broadcast('save:ok', null);
  }
}

const tellBackupFailed = () => broadcast('backup:error', { message: NO_BACKUP });

/** Makes the daily backup, and one in a newly chosen folder. The others are made by calling what it returns. */
function keepBackups(vault: Vault, backups: Backups) {
  let changedSinceBackup = false;
  let daily: Promise<void> = Promise.resolve();
  let held: Promise<unknown> = Promise.resolve();

  const backUp = async (reason: BackupReason): Promise<BackUpNowResult> => {
    const hadChanges = changedSinceBackup;
    // Before the copy starts, so that a change made during it counts for the next one.
    changedSinceBackup = false;
    // What was saved earlier is still worth copying, unless it is damaged.
    const files = await vault.saveForCopy();
    const result = await backups.run(reason, files === 'unusable' ? CANNOT_SAVE : undefined);
    if (files !== 'saved' || (hadChanges && !result.ok)) changedSinceBackup = true;
    broadcast('backup:changed', null);
    if (!result.ok) tellBackupFailed();
    return { ...result, lacksLatest: files === 'behind' };
  };
  const hasNewChanges = () => changedSinceBackup;

  // One after another, and a quit waits for them.
  const backUpIfNeeded = (needed: () => boolean | Promise<boolean>) => {
    daily = daily
      .then(async () => {
        if (await needed()) await backUp('daily');
      })
      .catch((error) => console.error('The daily backup failed', error));
  };

  vault.on('changed', () => (changedSinceBackup = true));
  vault.on('state', (state) => {
    if (state === 'unlocked') backUpIfNeeded(() => backups.dueToday());
  });

  const backupDirChosen = () => {
    // In first run there is nothing to copy yet. The first unlock makes that backup.
    if (vault.state() !== 'unlocked') return;
    broadcast('backup:changed', null); // the list is of another folder now
    // After a failure too, so that the warning goes only once a backup has worked.
    backUpIfNeeded(async () => (await backups.dueToday()) || backups.status().lastError !== null);
  };

  /** For a quit, after the lock: ends what is running, then backs up what has changed. */
  const finishBackups = async () => {
    await held;
    await daily;
    if (changedSinceBackup) await backUp('quit');
    await backups.settled();
  };
  const holdQuit = <T>(work: Promise<T>): Promise<T> => {
    held = Promise.allSettled([held, work]);
    return work;
  };
  return { backUp, hasNewChanges, backupDirChosen, finishBackups, holdQuit };
}

/** Every lock goes through here. False if something could not be saved: the vault then stays unlocked. */
async function lockVault(vault: Vault): Promise<boolean> {
  try {
    await vault.lock();
    return true;
  } catch (error) {
    console.error('Not locked, because the data could not be saved', error);
    // The data file has been reported already, and the next save puts that right. Nothing else has.
    if (error !== saveError) lockFailed = true;
    refused = quitting ? NOT_CLOSED : NOT_LOCKED;
    tellSaveStatus();
    return false;
  }
}

// Locks on idle, sleep and screen lock. Must wait until the app is ready.
function lockWhenAway(vault: Vault, settings: SettingsStore) {
  const autoLock = new AutoLock({
    getIdleSeconds: () => idleSecondsOverride() ?? powerMonitor.getSystemIdleTime(),
    getMinutes: () => settings.get().autoLockMinutes,
    isUnlocked: () => vault.state() === 'unlocked',
    // Not the `lock` that brings the window forward on a failure: that would show data while she is away.
    // A failure leaves the vault unlocked, so a later poll tries again.
    lock: () => void lockVault(vault),
    pollMs: testHooks ? 500 : undefined,
  });
  // The system does not wait for the save before sleeping. The save is atomic, so that is safe.
  vault.on('state', (state) => {
    if (state === 'locked') autoLock.onLocked();
  });
  powerMonitor.on('suspend', () => autoLock.onSystemEvent('suspend'));
  powerMonitor.on('lock-screen', () => autoLock.onSystemEvent('lock-screen'));
  autoLock.start();
  app.on('will-quit', () => autoLock.stop());
}

// Holds every quit back until the data is saved, locked and backed up, then quits for real.
function lockBeforeQuitting(vault: Vault, backups: Backups, open: () => void, finishBackups: () => Promise<void>) {
  const lockAndBackUp = async () => {
    const limit = testHooks?.backupLimitMs ?? BACKUP_LIMIT_MS;
    const deadline = Date.now() + limit;
    const locking = lockVault(vault);
    // A lock can wait behind a restore that hangs. The vault is locked then, so there is nothing to save.
    const answered = await atMost(limit, locking);
    if ((answered || vault.state() === 'unlocked') && !(await locking)) {
      quitting = false;
      open();
      return;
    }
    // The page still shows what was open before the lock, so it may not stay long.
    const hide = setTimeout(() => mainWindow && hideWindow(mainWindow), HIDE_AFTER_MS);
    const finished = await atMost(Math.max(0, deadline - Date.now()), finishBackups()).catch((error) => {
      console.error('The last backup failed', error);
      return true;
    });
    clearTimeout(hide);
    if (!finished) {
      console.error('The backup folder does not answer. Quitting without the last backup.');
      // Files that are being put in place are never left half done. That needs no backup folder.
      await backups.replaced();
      // A file operation that hangs would also keep the process from ending by itself.
      app.once('quit', () => process.kill(process.pid, 'SIGKILL'));
    }
    readyToQuit = true;
    app.quit();
  };
  app.on('before-quit', (event) => {
    if (readyToQuit) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    void lockAndBackUp();
  });
}

// Must come before the single-instance lock, which is kept in this folder.
const userDataDir = process.env.TH_USER_DATA_DIR;
if (userDataDir) app.setPath('userData', userDataDir);

// Only one copy may run, so that two never write the same data file.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  start();
}
