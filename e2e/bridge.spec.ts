import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { completeFirstRun, expect, setNow, test } from './fixtures';

test('the page can learn where chosen files are, in the order they were chosen', async ({ launchApp, documentsDir }) => {
  const { page } = await launchApp();
  const files = ['Café notes.pdf', 'Lab.docx'].map((name) => join(documentsDir, name));
  for (const file of files) writeFileSync(file, 'x');
  await page.evaluate(() => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
    document.body.append(input);
  });
  await page.locator('input[type=file]').setInputFiles(files);
  const paths = await page.evaluate(() => {
    const { files } = document.querySelector<HTMLInputElement>('input[type=file]')!;
    return (window as any).th.pathsOf([...files!, new File(['x'], 'made up.txt')]);
  });
  expect(paths).toEqual([...files, '']);
});

test('a test can set the time the app goes by, and give it back', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); const { app, page } = ctx;
  const backUp = () =>
    page.evaluate(async () => {
      const { invoke } = (window as any).th;
      await invoke('backup:runNow');
      return new Date((await invoke('backup:status')).lastOkAt).getTime();
    });
  await setNow(app, '2031-03-04T07:30:00');
  expect(await backUp()).toBe(new Date('2031-03-04T07:30:00').getTime());
  await expect(setNow(app, 'noon')).rejects.toThrow('Not a time: noon');
  // A time that is refused changes nothing.
  const task = await page.evaluate(() => (window as any).th.invoke('tasks:add', { title: 'Order yeast' }));
  expect(task.createdAt).toBe(new Date('2031-03-04T07:30:00').toISOString());
  await setNow(app, null);
  expect(Math.abs((await backUp()) - Date.now())).toBeLessThan(60_000);
});
