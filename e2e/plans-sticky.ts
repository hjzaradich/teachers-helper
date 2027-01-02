import type { Locator } from '@playwright/test';
import { expect } from './fixtures';

/** Scrolls `under` to where `over` is, and sees that `over` is the one that can be seen and clicked there. */
export async function expectOnTop(over: Locator, under: Locator): Promise<void> {
  const middle = async (of: Locator) => {
    const box = (await of.boundingBox())!;
    return box.y + box.height / 2;
  };
  await expect(async () => {
    const by = (await middle(under)) - (await middle(over));
    await under.evaluate((element, y) => element.closest('.content')!.scrollBy(0, y), by);
    expect(Math.abs((await middle(under)) - (await middle(over)))).toBeLessThan(8);
  }).toPass({ timeout: 5000 });
  const isOnTop = await over.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  expect(isOnTop).toBe(true);
}
