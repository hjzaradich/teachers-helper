// The shortcut that opens quick capture, in Electron's form, such as Control+Alt+N.

export const DEFAULT_SHORTCUT = 'Control+Alt+N';

/**
 * Given to `capture:setShortcut` when she begins to record: the shortcut is let go, so that its keys
 * reach the page. It comes back with the next one given, also the same, and when she leaves the window.
 */
export const RECORDING = '';

/** In the order in which a Mac shows them. `Super` is ⌘ there. */
const MODIFIERS = [
  { name: 'Control', sign: '⌃', word: 'Ctrl' },
  { name: 'Alt', sign: '⌥', word: 'Alt' },
  { name: 'Shift', sign: '⇧', word: 'Shift' },
  { name: 'Super', sign: '⌘', word: 'Win' },
];
const ARROWS: Record<string, string> = { Up: '↑', Down: '↓', Left: '←', Right: '→' };

const HOLD = 'Hold ⌃, ⌥ or ⌘ and press one other key.';
const OTHER_KEY = 'Use a letter, a number, an arrow or an F key with it.';
const NEEDED = 'Your Mac or this app needs that one. Try another, such as ⌃⌥N.';

// Taken from every app at once, these would be missed: copy, quit, move through text, take a picture of the
// screen. With ⌃ they are the same commands on other systems, and edit text on a Mac. ⌘L locks this app.
const withShift = (held: string, key: string) => (held === 'Super' ? `Shift+Super+${key}` : `${held}+Shift+${key}`);
const NEEDED_ONES = new Set([
  ...['Control', 'Super'].flatMap((held) => [
    ...[...'QWCVXAZKHMLSPNOTF'].map((letter) => `${held}+${letter}`),
    ...[...'ZQ3456'].map((key) => withShift(held, key)),
  ]),
  ...['Control', 'Alt', 'Super'].flatMap((held) =>
    Object.keys(ARROWS).flatMap((arrow) => [`${held}+${arrow}`, withShift(held, arrow)]),
  ),
  'Control+Super+Q', // locks the Mac
  'Control+Super+F',
  'Alt+Super+H',
  // The box's own: choose a student, save as a task.
  'Alt+1',
  'Alt+2',
  'Alt+3',
  'Alt+T',
]);

const isKey = (key: string) => /^([A-Z0-9]|F([1-9]|1\d|2[0-4]))$/.test(key) || Object.hasOwn(ARROWS, key);

/** Why this cannot be the shortcut, in a sentence. Null if it can. */
export function whyNot(shortcut: string): string | null {
  const held = shortcut.split('+');
  const key = held.pop()!;
  if (!held.some((name) => name !== 'Shift')) return HOLD;
  const inOrder = MODIFIERS.map(({ name }) => name).filter((name) => held.includes(name));
  if (!isKey(key) || inOrder.join() !== held.join()) return OTHER_KEY;
  return NEEDED_ONES.has(shortcut) ? NEEDED : null;
}

interface PressedKeys {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

/**
 * The shortcut for the keys that are down. Null while there are only keys to hold. It goes by the
 * place of the key and not by what it types, since ⌥N types an accent on a Mac.
 */
export function recordShortcut(pressed: PressedKeys): { shortcut: string } | { refused: string } | null {
  const { code, ctrlKey, altKey, shiftKey, metaKey } = pressed;
  if (/^(Control|Alt|Shift|Meta|OS)(Left|Right)$|^(CapsLock|Fn|FnLock)$/.test(code)) return null;
  const down = [ctrlKey, altKey, shiftKey, metaKey];
  const held = MODIFIERS.filter((_, i) => down[i]).map(({ name }) => name);
  // A key without a name here, such as Comma, stays as it is and is refused.
  const key = /^(?:Key([A-Z])|Digit(\d)|Arrow(\w+))$/.exec(code)?.slice(1).find(Boolean) ?? (code || 'Unidentified');
  const shortcut = [...held, key].join('+');
  const refused = whyNot(shortcut);
  return refused === null ? { shortcut } : { refused };
}

/** ⌃⌥N on a Mac, Ctrl+Alt+N elsewhere. */
export function shortcutLabel(shortcut: string, onMac: boolean): string {
  const parts = shortcut.split('+').map((part) => {
    const modifier = MODIFIERS.find(({ name }) => name === part);
    return (modifier && (onMac ? modifier.sign : modifier.word)) ?? ARROWS[part] ?? part;
  });
  return parts.join(onMac ? '' : '+');
}
