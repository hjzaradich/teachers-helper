import { BrowserWindow, shell } from 'electron';
import path from 'node:path';
import { APP_ORIGIN } from '../security/app-protocol';
import { installNavigationGuard } from '../security/navigation-guard';
import { testHooks } from '../test-hooks';

// Tests record the address instead of starting a browser.
function openExternal(url: string) {
  if (testHooks) testHooks.openExternalCalls.push(url);
  else shell.openExternal(url).catch((error) => console.error('Could not open a link', error));
}

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  installNavigationGuard(win, openExternal);
  void win.loadURL(`${APP_ORIGIN}index.html`);
  return win;
}
