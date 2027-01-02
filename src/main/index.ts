import { app, Menu, powerMonitor, session, type BrowserWindow } from 'electron';
import path from 'node:path';
import { DEFAULT_SHORTCUT } from '../shared/capture/shortcut';
import { atMost } from './at-most';
import { classViewState } from './class-view-state';
import { keepBackups } from './backup-schedule';
import { DayWatch } from './day';
import { registerCapture } from './features/capture';
import { CaptureShortcut } from './features/capture/shortcut';
import { registerClassView } from './features/class-view';
import { registerConference } from './features/conference';
import type { FeatureContext } from './features/context';
import { registerHandoff } from './features/handoff';
import { registerGrading } from './features/grading';
import { registerLabs } from './features/labs';
import { addClaudeLab } from './features/labs/labs';
import { registerLibrary } from './features/library';
import { registerPlans } from './features/plans';
import { registerPeople } from './features/people';
import { registerSamples } from './features/samples';
import { registerToday } from './features/today';
import { registerBackupHandlers } from './ipc/handlers/backup';
import { registerExportHandlers } from './ipc/handlers/export';
import { registerSettingsHandlers } from './ipc/handlers/settings';
import { registerTaskHandlers } from './ipc/handlers/tasks';
import { registerVaultHandlers } from './ipc/handlers/vault';
import { broadcast, configureIpc } from './ipc/register';
import { resolvePaths } from './paths';
import { Printer } from './printing/printer';
import { SafeQuit } from './quit';
import { SaveStatus } from './save-status';
import { registerAppScheme, serveAppBundle } from './security/app-protocol';
import { appSession } from './security/app-session';
import { AutoLock } from './security/auto-lock';
import { installNetworkBlock, restrictChromiumNetworking } from './security/network-block';
import { refusePermissions } from './security/permissions';
import { SettingsStore } from './settings';
import {
  idleSecondsOverride,
  nowOverride,
  onCapture,
  onPrintSample,
  onSetNow,
  testHooks,
  testMigrations,
} from './test-hooks';
import { Attachments, sweepAttachments } from './vault/attachments';
import { BACKUP_LIMIT_MS, Backups } from './vault/backup';
import { Vault } from './vault/vault';
import { buildAppMenu } from './windows/app-menu';
import { CaptureWindow } from './windows/capture-window';
import { bringForward, createMainWindow, hideWindow } from './windows/main-window';
import { createTray } from './windows/tray';

const NO_BACKUP = 'The backup did not work. Check the backup folder in Settings.';

let mainWindow: BrowserWindow | null = null;

// Both must happen before the app is ready.
registerAppScheme();
restrictChromiumNetworking();

// No window is made until pages can be served and the network is shut.
const ready = app.whenReady().then(() => {
  const windows = appSession();
  serveAppBundle(windows.protocol, path.join(__dirname, '../renderer'));
  // No window uses the default session, but the main process can still send requests through it.
  for (const each of [windows, session.defaultSession]) {
    installNetworkBlock(each);
    refusePermissions(each);
  }
});

// Brings the window forward, making it first if there is none.
async function showMainWindow(
  settings: SettingsStore,
  backups: Backups,
  saveStatus: SaveStatus,
  safeQuit: SafeQuit,
  loaded: () => void,
) {
  await ready;
  if (mainWindow) return bringForward(mainWindow);
  mainWindow = createMainWindow({ settings, mayClose: () => safeQuit.isReady() });
  mainWindow.on('closed', () => (mainWindow = null));
  // A page that loads after a failed save was not there to be told.
  mainWindow.webContents.on('did-finish-load', () => {
    if (saveStatus.hasProblem()) saveStatus.tell();
    if (backups.status().lastError) tellBackupFailed();
    loaded();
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
    shortcut: DEFAULT_SHORTCUT,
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
  const { backUp, hasNewChanges, backupDirChosen, finishBackups, holdQuit } = keepBackups({
    vault,
    backups,
    tellChanged: () => broadcast('backup:changed', null),
    tellFailed: tellBackupFailed,
  });
  const saveStatus = new SaveStatus(tellSaveStatus);

  const open = () => {
    // Locked for a quit: the window still shows what was open, and is about to go.
    if (safeQuit.isQuitting() && vault.state() !== 'unlocked') return;
    void showMainWindow(settings, backups, saveStatus, safeQuit, makeCaptureWindow);
  };
  const safeQuit: SafeQuit = new SafeQuit({
    vault,
    backups,
    saveStatus,
    finishBackups,
    limitMs: () => testHooks?.backupLimitMs ?? BACKUP_LIMIT_MS,
    open,
    hideWindow: () => mainWindow && hideWindow(mainWindow),
    quit: () => app.quit(),
    killAtQuit: () => app.once('quit', () => process.kill(process.pid, 'SIGKILL')),
  });
  const quit = () => app.quit();
  // What the button, the search box, the menu and the menu bar item all do.
  const lock = async () => {
    if (!(await safeQuit.lockVault())) open();
  };

  const classView = classViewState();
  const lockHolds: (() => boolean)[] = [];
  // What New note and the capture shortcut do.
  const newNote = () => {
    // Not during first run, on the projector, or when the app is about to go.
    if (vault.state() === 'none' || classView.isOn() || safeQuit.isQuitting()) return;
    void ready.then(() => captureWindow.show());
  };
  const captureWindow = new CaptureWindow({
    isLocked: () => vault.state() !== 'unlocked',
    isQuitting: () => safeQuit.isQuitting(),
    mayClose: () => safeQuit.isReady(),
  });
  // After the main window, so that the app starts as fast as without it. Not needed during first run.
  const makeCaptureWindow = () => {
    if (vault.state() !== 'none') captureWindow.make();
  };
  vault.on('state', (state) => (state === 'locked' ? captureWindow.locked() : makeCaptureWindow()));
  // A box that is open may hold a name or a note. What is typed in it stays for the next time.
  classView.onChange((on) => on && captureWindow.hide());
  const pressShortcut = () => (captureWindow.isShown() ? captureWindow.hide() : newNote());
  const captureShortcut = new CaptureShortcut({ settings, press: pressShortcut });
  app.on('will-quit', () => captureShortcut.stop());
  onCapture({
    shortcut: pressShortcut,
    picture: async () => (await captureWindow.current()!.webContents.capturePage()).toPNG().toString('base64'),
  });

  const isUnlocked = () => vault.state() === 'unlocked';
  const days = new DayWatch({ now: clock.now, isUnlocked });
  onSetNow(() => days.look());
  const attachments = new Attachments({ dir: paths.attachmentsDir });
  days.onDay(() => void sweepAttachments(vault, attachments, clock.now()));

  configureIpc({ isUnlocked });
  registerVaultHandlers({ vault, lock, backups, backUpNow: () => backUp('manual'), holdQuit });
  registerSettingsHandlers(settings, backupDirChosen);
  registerTaskHandlers(vault, clock);
  registerExportHandlers({ vault, attachments }, holdQuit);
  registerBackupHandlers({
    vault,
    backups,
    settings,
    backUpNow: () => backUp('manual'),
    hasNewChanges,
    lock: () => safeQuit.lockVault(),
    isQuitting: () => safeQuit.isQuitting(),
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
    holdQuit,
    onDay: (fn) => days.onDay(fn),
    mainWindow: () => mainWindow,
    openMainWindow: open,
    attachments,
    classView,
    holdLock: (fn) => void lockHolds.push(fn),
  };
  registerToday(features);
  const files = registerLibrary(features);
  registerLabs(features);
  registerHandoff(features, { files, addClaudeLab });
  registerPlans(features);
  registerPeople(features);
  registerCapture(features, {
    shortcut: captureShortcut,
    hide: () => captureWindow.hide(),
    fit: (page, height) => captureWindow.fit(page, height),
  });
  registerClassView(features);
  registerGrading(features);
  registerSamples(features);
  registerConference(features);
  tellWindows(vault, days, saveStatus, safeQuit);
  days.start();
  app.on('will-quit', () => days.stop());
  app.on('before-quit', (event) => safeQuit.beforeQuit(event));
  void ready.then(() => {
    lockWhenAway(vault, settings, safeQuit, () => lockHolds.some((holds) => holds()));
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildAppMenu({ lock, quit })));
    captureShortcut.start();
    const showInTray = createTray(trayIconFile(), vault.state(), {
      open,
      newNote,
      lock,
      quit,
      isClassView: classView.isOn,
      takenShortcut: () => {
        const { shortcut, shortcutTaken } = captureShortcut.state();
        return shortcutTaken ? shortcut : null;
      },
    });
    vault.on('state', showInTray);
    classView.onChange(() => showInTray(vault.state()));
    captureShortcut.onChange(() => showInTray(vault.state()));
  });
  app.on('second-instance', open);
  app.on('activate', open); // a click on the Dock icon
  open();
}

function trayIconFile(): string {
  return path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, '../../resources'), 'trayTemplate.png');
}

// Passes what happens to the data on to every window.
function tellWindows(vault: Vault, days: DayWatch, saveStatus: SaveStatus, safeQuit: SafeQuit) {
  vault.on('state', (state) => {
    // First, so that no screen is drawn without what starts on this day.
    if (state === 'unlocked') days.unlocked();
    if (state === 'locked') saveStatus.locked();
    // A quit locks first. The unlock screen must not flash up just before the window goes.
    if (safeQuit.isQuitting() && state === 'locked') return;
    broadcast('vault:state', { state, recoveryCodeBroken: vault.recoveryCodeBroken() });
  });
  vault.on('changed', (tables) => broadcast('data:changed', { tables }));
  vault.on('save-error', (error) => {
    console.error('The data file could not be saved', error);
    saveStatus.saveFailed(error);
  });
  vault.on('saved', () => saveStatus.saved());
}

function tellSaveStatus(warning: string | null) {
  if (warning === null) broadcast('save:ok', null);
  else broadcast('save:error', { message: warning });
}

const tellBackupFailed = () => broadcast('backup:error', { message: NO_BACKUP });

// Locks on idle, sleep and screen lock. Must wait until the app is ready.
function lockWhenAway(vault: Vault, settings: SettingsStore, safeQuit: SafeQuit, isHeld: () => boolean) {
  const autoLock = new AutoLock({
    getIdleSeconds: () => idleSecondsOverride() ?? powerMonitor.getSystemIdleTime(),
    getMinutes: () => settings.get().autoLockMinutes,
    isUnlocked: () => vault.state() === 'unlocked',
    isHeld,
    // Not the `lock` that brings the window forward on a failure: that would show data while she is away.
    // A failure leaves the vault unlocked, so a later poll tries again.
    lock: () => void safeQuit.lockVault(),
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

// Must come before the single-instance lock, which is kept in this folder.
const userDataDir = process.env.TH_USER_DATA_DIR;
if (userDataDir) app.setPath('userData', userDataDir);

// Only one copy may run, so that two never write the same data file.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  start();
}
