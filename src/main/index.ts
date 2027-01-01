import { app, BrowserWindow, session } from 'electron';
import path from 'node:path';
import { registerSettingsHandlers } from './ipc/handlers/settings';
import { registerVaultHandlers } from './ipc/handlers/vault';
import { configureIpc } from './ipc/register';
import { resolvePaths } from './paths';
import { registerAppScheme, serveAppBundle } from './security/app-protocol';
import { installNetworkBlock, restrictChromiumNetworking } from './security/network-block';
import { SettingsStore } from './settings';
import { testMigrations } from './test-hooks';
import { Vault } from './vault/vault';
import { createMainWindow } from './windows/main-window';

let mainWindow: BrowserWindow | null = null;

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
