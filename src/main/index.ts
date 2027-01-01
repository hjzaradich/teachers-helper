import { app, BrowserWindow, session } from 'electron';
import path from 'node:path';
import { registerSettingsHandlers } from './ipc/handlers/settings';
import { registerTaskHandlers } from './ipc/handlers/tasks';
import { registerVaultHandlers } from './ipc/handlers/vault';
import { broadcast, configureIpc } from './ipc/register';
import { resolvePaths } from './paths';
import { registerAppScheme, serveAppBundle } from './security/app-protocol';
import { installNetworkBlock, restrictChromiumNetworking } from './security/network-block';
import { SettingsStore } from './settings';
import { testMigrations } from './test-hooks';
import { Vault } from './vault/vault';
import { createMainWindow } from './windows/main-window';

let mainWindow: BrowserWindow | null = null;

// True from the first request to quit, unless the quit has to be called off.
let quitting = false;

// Both must happen before the app is ready.
registerAppScheme();
restrictChromiumNetworking();

// No window is made until pages can be served and the network is shut.
const ready = app.whenReady().then(() => {
  serveAppBundle(path.join(__dirname, '../renderer'));
  installNetworkBlock(session.defaultSession);
});

// Brings the window forward, making it first if there is none.
async function showMainWindow() {
  await ready;
  if (!mainWindow) {
    mainWindow = createMainWindow();
    mainWindow.on('closed', () => (mainWindow = null));
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Opens nothing yet: no file or folder is made until first run is finished.
function setUpData() {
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
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  registerVaultHandlers(vault);
  registerSettingsHandlers(settings);
  registerTaskHandlers(vault);
  tellWindows(vault);
  lockBeforeQuitting(vault);
}

// Passes what happens to the data on to every window.
function tellWindows(vault: Vault) {
  vault.on('state', (state) => {
    // A quit locks first. The unlock screen must not flash up just before the window goes.
    if (quitting && state === 'locked') return;
    broadcast('vault:state', { state });
  });
  vault.on('changed', (tables) => broadcast('data:changed', { tables }));
  vault.on('save-error', (error) => {
    console.error('The data file could not be saved', error);
    broadcast('save:error', { message: "Your latest changes are not saved yet. Teacher's Helper will keep trying." });
  });
  vault.on('saved', () => broadcast('save:ok', null));
}

// Holds every quit back until the data is saved and locked, then quits for real.
function lockBeforeQuitting(vault: Vault) {
  let locked = false;
  app.on('before-quit', (event) => {
    if (locked) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    vault.lock().then(
      () => {
        locked = true;
        app.quit();
      },
      (error) => {
        console.error('Not quitting, because the data could not be saved', error);
        quitting = false;
        void showMainWindow();
      },
    );
  });
}

// Must come before the single-instance lock, which is kept in this folder.
const userDataDir = process.env.TH_USER_DATA_DIR;
if (userDataDir) app.setPath('userData', userDataDir);

// Only one copy may run, so that two never write the same data file.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  setUpData();
  app.on('second-instance', () => void showMainWindow());
  app.on('activate', () => void showMainWindow()); // a click on the Dock icon
  void showMainWindow();
}
