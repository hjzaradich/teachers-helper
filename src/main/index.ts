import { app, Menu, powerMonitor, session, type BrowserWindow } from 'electron';
import path from 'node:path';
import { registerSettingsHandlers } from './ipc/handlers/settings';
import { registerTaskHandlers } from './ipc/handlers/tasks';
import { registerVaultHandlers } from './ipc/handlers/vault';
import { broadcast, configureIpc } from './ipc/register';
import { resolvePaths } from './paths';
import { registerAppScheme, serveAppBundle } from './security/app-protocol';
import { AutoLock } from './security/auto-lock';
import { installNetworkBlock, restrictChromiumNetworking } from './security/network-block';
import { SettingsStore } from './settings';
import { idleSecondsOverride, testHooks, testMigrations } from './test-hooks';
import { Vault } from './vault/vault';
import { buildAppMenu } from './windows/app-menu';
import { bringForward, createMainWindow } from './windows/main-window';
import { createTray } from './windows/tray';

const NOT_SAVED = "Your latest changes are not saved yet. Teacher's Helper will keep trying.";

let mainWindow: BrowserWindow | null = null;

// True from the first request to quit, unless the quit has to be called off.
let quitting = false;

// True once the data is saved and locked for a quit. Until then, closing the window only hides it.
let readyToQuit = false;

// Why the last save failed, until one works.
let saveError: Error | null = null;

// True from a lock that failed for another reason, such as the keys file, until a lock works.
let lockFailed = false;

// Both must happen before the app is ready.
registerAppScheme();
restrictChromiumNetworking();

// No window is made until pages can be served and the network is shut.
const ready = app.whenReady().then(() => {
  serveAppBundle(path.join(__dirname, '../renderer'));
  installNetworkBlock(session.defaultSession);
});

// Brings the window forward, making it first if there is none.
async function showMainWindow(settings: SettingsStore) {
  await ready;
  if (mainWindow) return bringForward(mainWindow);
  mainWindow = createMainWindow({ settings, mayClose: () => readyToQuit });
  mainWindow.on('closed', () => (mainWindow = null));
  // A page that loads after a failed save was not there to be told.
  mainWindow.webContents.on('did-finish-load', () => {
    if (saveError || lockFailed) tellSaveStatus();
  });
}

function start() {
  // Opens nothing yet: no file or folder is made until first run is finished.
  const paths = resolvePaths(app.getPath('userData'), process.env.TH_DOCUMENTS_DIR || app.getPath('documents'));
  const vault = new Vault(paths, { migrations: testMigrations() });
  const settings = new SettingsStore(paths.settingsFile, {
    libraryDir: paths.defaultLibraryDir,
    backupDir: paths.defaultBackupDir,
    handoffDir: paths.defaultHandoffDir,
    autoLockMinutes: 15,
    shortcut: 'Control+Alt+N',
    windowBounds: null,
  });

  const open = () => void showMainWindow(settings);
  const quit = () => app.quit();
  // What the button, the search box, the menu and the menu bar item all do.
  const lock = async () => {
    if (!(await lockVault(vault))) open();
  };

  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  registerVaultHandlers(vault, lock);
  registerSettingsHandlers(settings);
  registerTaskHandlers(vault);
  tellWindows(vault);
  lockBeforeQuitting(vault, open);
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
function tellWindows(vault: Vault) {
  vault.on('state', (state) => {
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
  if (saveError || lockFailed) broadcast('save:error', { message: NOT_SAVED });
  else broadcast('save:ok', null);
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

// Holds every quit back until the data is saved and locked, then quits for real.
function lockBeforeQuitting(vault: Vault, open: () => void) {
  app.on('before-quit', (event) => {
    if (readyToQuit) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    void lockVault(vault).then((locked) => {
      if (locked) {
        readyToQuit = true;
        app.quit();
      } else {
        quitting = false;
        open();
      }
    });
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
