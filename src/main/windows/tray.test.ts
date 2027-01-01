import { expect, it, vi } from 'vitest';
import type { VaultState } from '../../shared/types';
import { buildTrayMenu } from './tray';

vi.mock('electron', () => ({ Menu: {}, nativeImage: {}, Tray: class {} }));

const actions = { open: vi.fn(), lock: vi.fn(), quit: vi.fn() };

it('offers Open, Lock and Quit, with Lock only when unlocked', () => {
  const labels = (s: VaultState) => buildTrayMenu(s, actions).filter((i) => i.label).map((i) => [i.label, i.enabled !== false]);
  expect(labels('unlocked')).toEqual([["Open Teacher's Helper", true], ['Lock', true], ['Quit', true]]);
  expect(labels('locked')).toEqual([["Open Teacher's Helper", true], ['Lock', false], ['Quit', true]]);
});

it('each item does what it says', () => {
  const click = (label: string) => {
    const item = buildTrayMenu('unlocked', actions).find((i) => i.label === label)!;
    (item.click as () => void)();
    const called = Object.entries(actions).filter(([, action]) => action.mock.calls.length > 0).map(([name]) => name);
    vi.clearAllMocks();
    return called;
  };
  expect([click("Open Teacher's Helper"), click('Lock'), click('Quit')]).toEqual([['open'], ['lock'], ['quit']]);
});
