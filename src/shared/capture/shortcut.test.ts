import { describe, expect, it } from 'vitest';
import { DEFAULT_SHORTCUT, recordShortcut, shortcutLabel, whyNot } from './shortcut';

const keys = (code: string, held = '') => ({
  code,
  ctrlKey: held.includes('⌃'),
  altKey: held.includes('⌥'),
  shiftKey: held.includes('⇧'),
  metaKey: held.includes('⌘'),
});
const recorded = (code: string, held?: string) => recordShortcut(keys(code, held));

const HOLD = 'Hold ⌃, ⌥ or ⌘ and press one other key.';
const OTHER_KEY = 'Use a letter, a number, an arrow or an F key with it.';
const NEEDED = 'Your Mac or this app needs that one. Try another, such as ⌃⌥N.';

describe('recordShortcut', () => {
  it.each([
    ['KeyN', '⌃⌥', 'Control+Alt+N'],
    ['KeyN', '⌥', 'Alt+N'],
    ['Digit7', '⌥⌘', 'Alt+Super+7'],
    ['ArrowUp', '⌃⌥', 'Control+Alt+Up'],
    ['ArrowLeft', '⌃⌥⇧⌘', 'Control+Alt+Shift+Super+Left'],
    ['F5', '⌃', 'Control+F5'],
    ['F12', '⌃⇧', 'Control+Shift+F12'],
  ])('takes %s with %s as %s', (code, held, shortcut) => {
    expect(recorded(code, held)).toEqual({ shortcut });
    expect(whyNot(shortcut)).toBeNull();
  });

  it('waits while only keys to hold are down', () => {
    for (const code of ['ControlLeft', 'AltRight', 'ShiftLeft', 'MetaLeft', 'CapsLock', 'Fn']) {
      expect(recorded(code, '⌃')).toBeNull();
    }
  });

  it('refuses a key with nothing held, or only ⇧', () => {
    for (const [code, held] of [['KeyN', ''], ['KeyN', '⇧'], ['F5', ''], ['ArrowUp', ''], ['Space', '']]) {
      expect(recorded(code!, held)).toEqual({ refused: HOLD });
    }
  });

  it('refuses keys it has no name for', () => {
    for (const code of ['Space', 'Enter', 'Comma', 'Numpad1', 'F25', '']) {
      expect(recorded(code, '⌃⌥')).toEqual({ refused: OTHER_KEY });
    }
  });

  it('refuses what the Mac or the app needs', () => {
    for (const letter of 'QWCVXAZKHML') expect(recorded(`Key${letter}`, '⌘'), letter).toEqual({ refused: NEEDED });
    for (const [code, held] of [
      ['KeyC', '⌃'], ['KeyZ', '⇧⌘'], ['Digit4', '⇧⌘'], ['KeyQ', '⌃⌘'], ['KeyH', '⌥⌘'], ['ArrowLeft', '⌃'], ['ArrowLeft', '⇧⌥'],
      ['Digit1', '⌥'], ['KeyT', '⌥'], // what the box itself uses
    ]) {
      expect(recorded(code!, held), `${held}${code}`).toEqual({ refused: NEEDED });
    }
  });
});

describe('whyNot', () => {
  it('refuses what did not come from a record of keys', () => {
    for (const text of ['', 'N', 'Shift+N', 'Alt+Control+N', 'Control+Control+N', 'Control+Alt+', 'Control+Alt+Space', 'Nope+N', 'Control+n', 'Super+Q']) {
      expect(whyNot(text), text).not.toBeNull();
    }
    expect(whyNot(DEFAULT_SHORTCUT)).toBeNull();
  });
});

it('shows a shortcut with the signs of the Mac, and in words elsewhere', () => {
  expect(shortcutLabel('Control+Alt+N', true)).toBe('⌃⌥N');
  expect(shortcutLabel('Control+Alt+Shift+Super+Left', true)).toBe('⌃⌥⇧⌘←');
  expect(shortcutLabel('Control+Alt+N', false)).toBe('Ctrl+Alt+N');
});
