import type { MenuItemConstructorOptions } from 'electron';
import { expect, it, vi } from 'vitest';
import { buildAppMenu } from './app-menu';

vi.mock('../platform', () => ({ isMac: true }));

const actions = { lock: vi.fn(), quit: vi.fn() };
const itemsOf = (menu: MenuItemConstructorOptions[]) => menu.flatMap((m) => (Array.isArray(m.submenu) ? m.submenu : []));

it('has Lock on CmdOrCtrl+L and a standard Edit menu', () => {
  const menu = buildAppMenu(actions);
  const items = menu.flatMap((m) => (Array.isArray(m.submenu) ? m.submenu : []));
  expect(items.find((i) => i.label === 'Lock')!.accelerator).toBe('CmdOrCtrl+L');
  expect(menu.some((m) => m.role === 'editMenu')).toBe(true);
});

it('has the usual Mac items, and nothing for developers', () => {
  const items = itemsOf(buildAppMenu(actions));
  const roles = items.map((i) => i.role);
  expect(roles).toEqual(expect.arrayContaining(['hide', 'hideOthers', 'unhide', 'minimize', 'close']));
  for (const role of ['reload', 'forceReload', 'toggleDevTools'] as const) expect(roles).not.toContain(role);
  expect(items.find((i) => i.accelerator === 'CmdOrCtrl+Q')!.label).toBe("Quit Teacher's Helper");
});
