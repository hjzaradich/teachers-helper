import { app, BrowserWindow } from 'electron';
import { createMainWindow } from './windows/main-window';

let mainWindow: BrowserWindow | null = null;

// Brings the window forward, making it first if there is none.
async function showMainWindow() {
  await app.whenReady();
  if (!mainWindow) {
    mainWindow = createMainWindow();
    mainWindow.on('closed', () => (mainWindow = null));
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Must come before the single-instance lock, which is kept in this folder.
const userDataDir = process.env.TH_USER_DATA_DIR;
if (userDataDir) app.setPath('userData', userDataDir);

// Only one copy may run, so that two never write the same data file.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on('second-instance', () => void showMainWindow());
  app.on('activate', () => void showMainWindow()); // a click on the Dock icon
  void showMainWindow();
}
