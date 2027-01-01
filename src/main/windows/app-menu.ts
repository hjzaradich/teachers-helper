import type { MenuItemConstructorOptions } from 'electron';
import { isMac } from '../platform';

const SEPARATOR: MenuItemConstructorOptions = { type: 'separator' };

// Only a Mac can hide a whole app.
const HIDE_ITEMS: MenuItemConstructorOptions[] = isMac
  ? [{ role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, SEPARATOR]
  : [];

/** Takes the place of Electron's own menu, which has Reload and the developer tools. */
export function buildAppMenu(actions: { lock(): void; quit(): void }): MenuItemConstructorOptions[] {
  return [
    {
      label: "Teacher's Helper",
      submenu: [
        { role: 'about' },
        SEPARATOR,
        { label: 'Lock', accelerator: 'CmdOrCtrl+L', click: () => actions.lock() },
        SEPARATOR,
        ...HIDE_ITEMS,
        { label: "Quit Teacher's Helper", accelerator: 'CmdOrCtrl+Q', click: () => actions.quit() },
      ],
    },
    { role: 'editMenu' },
    { role: 'window', label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }] },
  ];
}
