import { Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import type { VaultState } from '../../shared/types';

interface TrayActions {
  open(): void;
  newNote(): void;
  lock(): void;
  quit(): void;
}

export function buildTrayMenu(state: VaultState, actions: TrayActions, classView = false): MenuItemConstructorOptions[] {
  return [
    { label: "Open Teacher's Helper", click: () => actions.open() },
    // Not during first run, and not while the projector may be on. Locked, the box asks for the passcode.
    { label: 'New note', enabled: state !== 'none' && !classView, click: () => actions.newNote() },
    { label: 'Lock', enabled: state === 'unlocked', click: () => actions.lock() },
    { type: 'separator' },
    { label: 'Quit', click: () => actions.quit() },
  ];
}

// An item that nothing refers to is garbage collected, and vanishes from the menu bar.
let tray: Tray | undefined;

/** Puts the item in the menu bar. Returns what to call when the vault's state or class view changes. */
export function createTray(
  iconFile: string,
  state: VaultState,
  actions: TrayActions & { isClassView(): boolean },
): (state: VaultState) => void {
  const showState = (next: VaultState) =>
    tray?.setContextMenu(Menu.buildFromTemplate(buildTrayMenu(next, actions, actions.isClassView())));
  try {
    const icon = nativeImage.createFromPath(iconFile); // also finds the @2x image beside it
    if (icon.isEmpty()) throw new Error('The menu bar icon is missing');
    icon.setTemplateImage(true); // drawn by the Mac in black or white, to suit the menu bar
    tray = new Tray(icon);
    tray.setToolTip("Teacher's Helper");
    showState(state);
  } catch (error) {
    console.error('The menu bar item could not be made', error);
  }
  return showState;
}
