import { BrowserWindow, screen, shell, type Rectangle } from 'electron';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { APP_ORIGIN } from '../security/app-protocol';
import { APP_PARTITION } from '../security/app-session';
import { installNavigationGuard } from '../security/navigation-guard';
import type { SettingsStore } from '../settings';
import { testHooks } from '../test-hooks';

const DEFAULT_SIZE = { width: 1200, height: 800 };
const MIN_SIZE = { width: 800, height: 600 };
const SAVE_BOUNDS_DELAY_MS = 500;

// How much of the title bar must be on a screen for her to find the window and drag it.
const GRIP = { width: 100, height: 15 };
const TITLE_BAR_HEIGHT = 30;

/** Hands a link to the browser or mail program. Tests record the address instead. */
export function openExternal(url: string) {
  if (testHooks) testHooks.openExternalCalls.push(url);
  else shell.openExternal(url).catch((error) => console.error('Could not open a link', error));
}

interface MainWindowOptions {
  settings: SettingsStore;
  /** False while closing the window should only hide it. */
  mayClose(): boolean;
}

export function createMainWindow({ settings, mayClose }: MainWindowOptions): BrowserWindow {
  const screens = [screen.getPrimaryDisplay(), ...screen.getAllDisplays()];
  const win = new BrowserWindow({
    ...placeWindow(settings.get().windowBounds, screens.map((display) => display.workArea)),
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    webPreferences: {
      partition: APP_PARTITION,
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  installNavigationGuard(win, openExternal);
  rememberBounds(win, settings);
  win.on('close', (event) => {
    if (mayClose()) return;
    event.preventDefault();
    hideWindow(win);
  });
  void win.loadURL(`${APP_ORIGIN}index.html`);
  return win;
}

// Windows to hide once they have left full screen.
const waitingToHide = new WeakSet<BrowserWindow>();

/** Shows a window that is hidden, minimized or behind another. */
export function bringForward(win: BrowserWindow): void {
  waitingToHide.delete(win);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Hiding a full screen window on a Mac leaves an empty black screen behind, so it leaves that first. */
export function hideWindow(win: BrowserWindow): void {
  if (!win.isFullScreen()) return win.hide();
  waitingToHide.add(win);
  win.once('leave-full-screen', () => {
    if (waitingToHide.delete(win)) win.hide();
  });
  win.setFullScreen(false);
}

/**
 * Where a new window goes. Without a position Electron centers it on the main screen, which is the
 * first of `workAreas`.
 */
export function placeWindow(saved: Rectangle | null, workAreas: Rectangle[]): Partial<Rectangle> {
  if (!saved) return DEFAULT_SIZE;
  const width = Math.max(MIN_SIZE.width, Math.round(saved.width));
  const height = Math.max(MIN_SIZE.height, Math.round(saved.height));
  const placed = { x: Math.round(saved.x), y: Math.round(saved.y), width, height };
  if (workAreas.some((area) => canBeDragged(placed, area))) return placed;
  const [main] = workAreas;
  return {
    width: Math.max(MIN_SIZE.width, Math.min(width, main.width)),
    height: Math.max(MIN_SIZE.height, Math.min(height, main.height)),
  };
}

function canBeDragged(win: Rectangle, area: Rectangle): boolean {
  const across = Math.min(win.x + win.width, area.x + area.width) - Math.max(win.x, area.x);
  const down = Math.min(win.y + TITLE_BAR_HEIGHT, area.y + area.height) - Math.max(win.y, area.y);
  return across >= GRIP.width && down >= GRIP.height;
}

/** Saves where the window is, once it has come to rest. A window that never moves saves nothing. */
export function rememberBounds(win: BrowserWindow, settings: SettingsStore): void {
  let saved = win.getBounds();
  let timer: NodeJS.Timeout | undefined;

  const save = () => {
    clearTimeout(timer);
    // A move made just before either of these must not be lost, nor their own bounds be saved.
    const windowBounds = win.isMinimized() || win.isFullScreen() ? win.getNormalBounds() : win.getBounds();
    if (isDeepStrictEqual(windowBounds, saved)) return;
    try {
      settings.update({ windowBounds });
      saved = windowBounds;
    } catch (error) {
      console.error('The window position could not be saved', error);
    }
  };
  const saveSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_BOUNDS_DELAY_MS);
  };

  win.on('move', saveSoon);
  win.on('resize', saveSoon);
  win.on('close', save);
  win.on('closed', () => clearTimeout(timer));
}
