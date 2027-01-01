// The small window of quick capture. Only its opening is here: Task Q2 makes it the box that the
// shortcut brings up.
import { BrowserWindow, shell } from 'electron';
import path from 'node:path';
import { APP_ORIGIN } from '../security/app-protocol';
import { installNavigationGuard } from '../security/navigation-guard';
import { testHooks } from '../test-hooks';

let captureWindow: BrowserWindow | null = null;

export const theCaptureWindow = (): BrowserWindow | null => captureWindow;

/** Shows the capture window, making it first if there is none. */
export function openCaptureWindow(): void {
  if (captureWindow) {
    captureWindow.show();
    captureWindow.focus();
    return;
  }
  const win = new BrowserWindow({
    width: 520,
    height: 220,
    title: 'Quick capture',
    maximizable: false,
    fullscreenable: false,
    // The same as the main window's. The content policy comes with the page, from app://.
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  captureWindow = win;
  win.on('closed', () => (captureWindow = null));
  installNavigationGuard(win, (url) => {
    // Tests record the address instead of starting a browser.
    if (testHooks) testHooks.openExternalCalls.push(url);
    else shell.openExternal(url).catch((error) => console.error('Could not open a link', error));
  });
  void win.loadURL(`${APP_ORIGIN}capture.html`);
}
