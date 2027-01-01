import type { BrowserWindow } from 'electron';
import { APP_ORIGIN } from './app-protocol';

// Links of these kinds are handed to the browser or mail program.
const EXTERNAL_SCHEMES = new Set(['http:', 'https:', 'mailto:']);

/** Keeps the window on the app's own pages. */
export function installNavigationGuard(win: BrowserWindow, openExternal: (url: string) => void): void {
  const handOff = (url: string) => {
    if (URL.canParse(url) && EXTERNAL_SCHEMES.has(new URL(url).protocol)) openExternal(url);
  };
  win.webContents.on('will-frame-navigate', (event) => {
    if (event.url.startsWith(APP_ORIGIN)) return;
    event.preventDefault();
    handOff(event.url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    handOff(url);
    return { action: 'deny' };
  });
}
