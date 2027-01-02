import { Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import { shortcutLabel } from '../../shared/capture/shortcut';
import type { VaultState } from '../../shared/types';
import { isMac } from '../platform';

interface TrayActions {
  open(): void;
  newNote(): void;
  lock(): void;
  quit(): void;
}

/** `takenShortcut` is the shortcut for New note, if another app has it. */
export function buildTrayMenu(
  state: VaultState,
  actions: TrayActions,
  classView = false,
  takenShortcut: string | null = null,
): MenuItemConstructorOptions[] {
  return [
    { label: "Open Teacher's Helper", click: () => actions.open() },
    // Not during first run, and not while the projector may be on. Locked, the box asks for the passcode.
    { label: 'New note', enabled: state !== 'none' && !classView, click: () => actions.newNote() },
    ...(classView ? [{ label: 'Class view is on. Leave it to use New note.', enabled: false }] : []),
    ...(takenShortcut ? [{ label: `Another app is using ${shortcutLabel(takenShortcut, isMac)}`, enabled: false }] : []),
    { label: 'Lock', enabled: state === 'unlocked', click: () => actions.lock() },
    { type: 'separator' },
    { label: 'Quit', click: () => actions.quit() },
  ];
}

// An item that nothing refers to is garbage collected, and vanishes from the menu bar.
let tray: Tray | undefined;

/** Puts the item in the menu bar. Returns what to call when the vault's state, class view or the shortcut changes. */
export function createTray(
  iconFile: string,
  state: VaultState,
  actions: TrayActions & { isClassView(): boolean; takenShortcut(): string | null },
): (state: VaultState) => void {
  const showState = (next: VaultState) =>
    tray?.setContextMenu(
      Menu.buildFromTemplate(buildTrayMenu(next, actions, actions.isClassView(), actions.takenShortcut())),
    );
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
