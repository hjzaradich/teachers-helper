import { expect, it, vi } from 'vitest';
import type { VaultState } from '../../shared/types';
import { buildTrayMenu } from './tray';

vi.mock('electron', () => ({ app: {}, Menu: {}, nativeImage: {}, Tray: class {} }));

const actions = { open: vi.fn(), newNote: vi.fn(), lock: vi.fn(), quit: vi.fn() };

const shown = (state: VaultState, classView = false) =>
  buildTrayMenu(state, actions, classView).filter((i) => i.label).map((i) => [i.label, i.enabled !== false]);

it('offers Open, New note, Lock and Quit, with Lock only when unlocked', () => {
  expect(shown('unlocked')).toEqual([["Open Teacher's Helper", true], ['New note', true], ['Lock', true], ['Quit', true]]);
  // The capture box asks for the passcode itself.
  expect(shown('locked')).toEqual([["Open Teacher's Helper", true], ['New note', true], ['Lock', false], ['Quit', true]]);
});

it('has New note off in class view and during first run', () => {
  const newNote = (state: VaultState, classView: boolean) => shown(state, classView).find(([label]) => label === 'New note')![1];
  expect([newNote('unlocked', true), newNote('locked', true), newNote('none', false)]).toEqual([false, false, false]);
});

it('says why New note is off in class view', () => {
  const line = ['Class view is on. Leave it to use New note.', false];
  for (const state of ['unlocked', 'locked'] as const) {
    expect(shown(state, true).slice(1, 3)).toEqual([['New note', false], line]);
    expect(shown(state)).not.toContainEqual(line);
  }
});

it('says that another app has the shortcut, below New note, which still works', () => {
  const labels = buildTrayMenu('unlocked', actions, false, 'Control+Alt+N').map((i) => [i.label, i.enabled !== false]);
  expect(labels.slice(1, 3)).toEqual([['New note', true], [expect.stringMatching(/^Another app is using (Ctrl\+Alt\+N|⌃⌥N)$/), false]]);
});

it('each item does what it says', () => {
  const click = (label: string) => {
    const item = buildTrayMenu('unlocked', actions).find((i) => i.label === label)!;
    (item.click as () => void)();
    const called = Object.entries(actions).filter(([, action]) => action.mock.calls.length > 0).map(([name]) => name);
    vi.clearAllMocks();
    return called;
  };
  expect([click("Open Teacher's Helper"), click('New note'), click('Lock'), click('Quit')]).toEqual([['open'], ['newNote'], ['lock'], ['quit']]);
});
