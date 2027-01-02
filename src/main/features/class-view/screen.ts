import type { BrowserWindow } from 'electron';

/** Fills the screen with the main window for class view, and puts it back as it was afterwards. */
export function fillScreen(mainWindow: () => BrowserWindow | null): { fill(): void; giveBack(): void } {
  /** Whether it was full before. Null while class view is off. */
  let before: boolean | null = null;
  return {
    fill() {
      const win = mainWindow();
      // Only at the start: after an unlock the window is as she left it.
      if (!win || before !== null) return;
      before = win.isFullScreen();
      if (!before) win.setFullScreen(true);
    },
    giveBack() {
      const win = mainWindow();
      // Not asked whether it is full now: a Mac says no while it is still on its way there.
      if (win && before === false) win.setFullScreen(false);
      before = null;
    },
  };
}
