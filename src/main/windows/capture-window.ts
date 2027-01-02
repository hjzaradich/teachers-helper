// The small window of quick capture. It waits, hidden, so that it is there at once.
import { BrowserWindow, screen, type Rectangle } from 'electron';
import path from 'node:path';
import { isMac } from '../platform';
import { APP_ORIGIN } from '../security/app-protocol';
import { APP_PARTITION } from '../security/app-session';
import { installNavigationGuard } from '../security/navigation-guard';
import { openExternal } from './main-window';

const SIZE = { width: 520, height: 420 };

// A page that keeps ending is made again this often in this time, and then only by the shortcut.
const MAX_REMAKES = 3;
const REMAKES_WITHIN_MS = 60_000;

const LOAD_CALLED_OFF = -3;

interface CaptureWindowOptions {
  isLocked(): boolean;
  isQuitting(): boolean;
  /** False while closing the window should only hide it. */
  mayClose(): boolean;
}

export class CaptureWindow {
  private win: BrowserWindow | null = null;
  private shown = false;
  private failures: number[] = [];

  constructor(private readonly options: CaptureWindowOptions) {}

  current(): BrowserWindow | null {
    return this.win;
  }

  isShown(): boolean {
    return this.shown;
  }

  /** Makes the window, hidden, if there is none. */
  make(): void {
    if (this.win || this.options.isQuitting()) return;
    const win = new BrowserWindow({
      ...SIZE,
      title: 'Quick capture',
      show: false,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // A panel opens over the app she is in, a full-screen one too, and gives the focus back to it when it hides.
      ...(isMac ? { type: 'panel' } : {}),
      // The same as the main window's. The content policy comes with the page, from app://.
      webPreferences: {
        partition: APP_PARTITION,
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    this.win = win;
    // Without skipTransformProcessType the app would go from the Dock.
    if (isMac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    installNavigationGuard(win, openExternal);
    win.on('blur', () => this.hide()); // a click elsewhere
    win.on('hide', () => (this.shown = false));
    win.on('close', (event) => {
      if (this.options.mayClose()) return;
      event.preventDefault();
      this.hide();
    });
    win.on('closed', () => this.forget(win));
    win.webContents.on('render-process-gone', (_event, { reason }) => this.failed(win, reason));
    win.webContents.on('did-fail-load', (_event, code, _text, _url, isMainFrame) => {
      if (isMainFrame && code !== LOAD_CALLED_OFF) this.failed(win, code);
    });
    this.load(win);
  }

  /** Shows the window on the screen the pointer is on, making it first if there is none. */
  show(): void {
    this.make();
    const { win } = this;
    if (!win) return;
    win.setBounds(placeBox(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea));
    this.shown = true;
    win.show();
    win.focus();
  }

  /** What is typed stays for the next time, except a passcode. */
  hide(): void {
    const { win } = this;
    // Hiding takes the focus from the window, which asks for this again.
    if (!win || !this.shown) return;
    this.shown = false;
    win.hide();
    // Later, as the page may be waiting for the answer to `capture:close`.
    if (this.options.isLocked()) setImmediate(() => win === this.win && !this.shown && this.remake());
  }

  /** To be called at every lock, so that nothing typed or shown stays in memory. */
  locked(): void {
    if (!this.win) return;
    if (this.options.isQuitting()) this.hide();
    else if (this.shown) this.load(this.win);
    // A new window has never drawn a name, so none can flash up when it is shown.
    else this.remake();
  }

  private remake(): void {
    this.drop();
    this.make();
  }

  private drop(): void {
    const { win } = this;
    if (!win) return;
    this.forget(win);
    win.destroy();
  }

  private forget(win: BrowserWindow): void {
    if (win !== this.win) return;
    this.win = null;
    this.shown = false;
  }

  private load(win: BrowserWindow): void {
    // did-fail-load tells of a failure.
    win.loadURL(`${APP_ORIGIN}capture.html`).catch(() => {});
  }

  private failed(win: BrowserWindow, reason: string | number): void {
    // Later, as a window may not go in the middle of its own event.
    setImmediate(() => {
      if (win !== this.win || this.options.isQuitting()) return;
      console.error('The page of quick capture ended', reason);
      const wasShown = this.shown;
      this.drop();
      const now = Date.now();
      this.failures = [...this.failures.filter((at) => now - at < REMAKES_WITHIN_MS), now];
      if (this.failures.length > MAX_REMAKES) return;
      if (wasShown) this.show();
      else this.make();
    });
  }
}

/** In the middle, a third of the way down. */
export function placeBox(area: Rectangle): Rectangle {
  const width = Math.min(SIZE.width, area.width);
  const height = Math.min(SIZE.height, area.height);
  const y = Math.min(area.y + Math.round(area.height / 3), area.y + area.height - height);
  return { x: area.x + Math.round((area.width - width) / 2), y, width, height };
}
