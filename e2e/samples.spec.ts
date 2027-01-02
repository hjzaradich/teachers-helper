// Work samples on the page of a student, with files made on the spot.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { makeLockedPdf, makePdf } from '../src/main/features/samples/testing';
import { completeFirstRun, expect, goTo, loadPractice, test as base, unlock } from './fixtures';

const PASSCODE = 'correct horse';
const MB = 1024 * 1024;

/** A folder of hers, where the files come from. */
const test = base.extend<{ desktop: string }>({
  desktop: async ({}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'th-desktop-'));
    await use(dir);
    await rm(dir, { recursive: true, force: true });
  },
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const attachButton = (page: Page) => page.getByLabel('Attach work sample');
const cards = (page: Page) => page.getByRole('list', { name: 'Work samples' }).getByRole('group');
const card = (page: Page, title: string) => page.getByRole('group', { name: title, exact: true });
const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

const invoke = (page: Page, channel: string, req?: unknown): Promise<any> =>
  page.evaluate(([name, payload]) => (window as any).th.invoke(name, payload), [channel, req] as const);
const sampleBytes = async (page: Page, channel: string, id: string): Promise<Buffer> =>
  Buffer.from(
    await page.evaluate(async ([name, sampleId]) => [...(await (window as any).th.invoke(name, { id: sampleId }))], [channel, id] as const),
  );

/** By way of Classes: a hash set while Today is shown makes the router warn. */
async function open(page: Page, id: string) {
  await goTo(page, 'Classes');
  await page.evaluate((to) => void (location.hash = to), `/classes/students/${id}`);
  await expect(attachButton(page)).toBeAttached();
}

/** A class with two made-up students and two assignments, and the page of the first. */
async function withStudent(page: Page) {
  const { id: classId } = await invoke(page, 'classes:create', {
    name: 'Period 1',
    students: [
      { name: 'Ana Ruiz', sortName: 'Ruiz, Ana' },
      { name: 'Bo Lind', sortName: 'Lind, Bo' },
    ],
    schoolOk: true,
  });
  const [rubric] = await invoke(page, 'rubrics:list');
  for (const title of ['Enzyme lab', 'Cell model']) {
    await invoke(page, 'assignments:create', { title, day: '2027-01-05', rubricId: rubric.id, classIds: [classId] });
  }
  const { students } = await invoke(page, 'classes:get', { id: classId });
  const idOf = (name: string): string => students.find((s: { name: string }) => s.name === name).id;
  await open(page, idOf('Ana Ruiz'));
  return { ana: idOf('Ana Ruiz'), bo: idOf('Bo Lind') };
}

/** A PNG. `row` gives the bytes of a line, three for each pixel. */
function makePng(width: number, height: number, row: (y: number) => Buffer): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8);
  const lines = Array.from({ length: height }, (_, y) => Buffer.concat([Buffer.alloc(1), row(y)]));
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(lines), { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const noise = (width: number, height: number) => makePng(width, height, () => Buffer.from(randomBytes(width * 3)));
/** The left half red, the right half blue. */
const redAndBlue = (width: number, height: number) => {
  const half = width / 2;
  const line = Buffer.concat([Buffer.alloc(half * 3, Buffer.from([255, 0, 0])), Buffer.alloc(half * 3, Buffer.from([0, 0, 255]))]);
  return makePng(width, height, () => line);
};

const put = (dir: string, name: string, bytes: Buffer | string): string => {
  writeFileSync(path.join(dir, name), bytes);
  return path.join(dir, name);
};

/** What a drag from Finder does. */
async function drop(page: Page, paths: string[], { release = true } = {}) {
  const client = await page.context().newCDPSession(page);
  const data = { items: [], files: paths, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', ...(release ? ['drop' as const] : [])] as const) {
    await client.send('Input.dispatchDragEvent', { type, x: 600, y: 400, data });
  }
  await client.detach();
}

const isLoaded = (page: Page, title: string) =>
  expect
    .poll(() => card(page, title).getByRole('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);

const lockNow = async (page: Page) => {
  await button(page, 'Lock').click();
  await expect(page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
};

const stored = (userDataDir: string) => {
  const dir = path.join(userDataDir, 'attachments');
  return existsSync(dir) ? readdirSync(dir).sort() : [];
};

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => path.join(dir, name))
    .filter((file) => statSync(file, { throwIfNoEntry: false })?.isFile());
}

test('a picture and a PDF show after a lock, and nothing readable of them is on the disk', async ({
  launchApp, userDataDir, documentsDir, desktop,
}) => {
  const temp = path.join(desktop, 'temp');
  mkdirSync(temp);
  const ctx = await launchApp({ env: { TMPDIR: temp } });
  const { page } = ctx;
  await completeFirstRun(ctx, PASSCODE);
  const { ana } = await withStudent(page);
  const secret = `Made up ${randomBytes(8).toString('hex')}`;
  const pdf = put(desktop, 'Enzyme report.pdf', makePdf({ pages: 3, text: secret }));
  await attachButton(page).setInputFiles([put(desktop, 'Cell model.v2.PNG', noise(300, 200)), pdf]);
  await expect(status(page, '2 files attached.')).toBeVisible();
  await expect(page.getByText('The original file stays where it is.')).toBeVisible();
  await isLoaded(page, 'Cell model.v2');
  await isLoaded(page, 'Enzyme report');
  expect(readFileSync(pdf).includes(secret)).toBe(true);
  // A picture that could be dragged would leave a readable copy wherever it is dropped.
  await expect(card(page, 'Cell model.v2').getByRole('img')).toHaveAttribute('draggable', 'false');

  const samples = await invoke(page, 'samples:list', { studentId: ana });
  expect(samples).toHaveLength(2);
  const readable: Buffer[] = [Buffer.from(secret)];
  for (const { id } of samples) {
    for (const channel of ['samples:bytes', 'samples:thumb']) {
      const bytes = await sampleBytes(page, channel, id);
      // Not the start, which is the same in many pictures.
      for (const part of [0.5, 0.75]) {
        const at = Math.floor(bytes.length * part);
        readable.push(bytes.subarray(at, at + 32));
      }
    }
  }
  const findReadable = () =>
    [userDataDir, documentsDir, temp]
      .flatMap(filesUnder)
      .filter((file) => readable.some((part) => readFileSync(file).includes(part)));
  expect(findReadable()).toEqual([]);

  await lockNow(page);
  expect(findReadable()).toEqual([]);
  await unlock(page, PASSCODE);
  await open(page, ana);
  await isLoaded(page, 'Cell model.v2');
  await isLoaded(page, 'Enzyme report');
  expect(findReadable()).toEqual([]);
});

test('what cannot be used is refused in words, and the rest is attached', async ({ launchApp, userDataDir, desktop }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, PASSCODE);
  await withStudent(page);
  mkdirSync(path.join(desktop, 'Lab photos'));
  await drop(page, [
    put(desktop, 'notes.png', 'only text'),
    put(desktop, 'locked.pdf', makeLockedPdf()),
    put(desktop, 'long.pdf', makePdf({ pages: 60 })),
    put(desktop, 'heavy.pdf', Buffer.concat([makePdf(), Buffer.alloc(10 * MB)])),
    path.join(desktop, 'Lab photos'),
    put(desktop, 'good.pdf', makePdf()),
  ]);
  await expect(page.getByRole('alert')).toHaveText([
    'notes.png: This kind of file cannot be used. Add a picture (PNG, JPEG or HEIC) or a PDF.',
    'locked.pdf: That PDF is locked with a password. Save a copy without one, and add that.',
    'long.pdf: That PDF has 60 pages. Save a copy with 50 or fewer, and add that.',
    'heavy.pdf: This PDF is larger than 10 MB. Make a smaller copy, and add that.',
    'Lab photos: This could not be read. Add a file that is on this computer, not a folder.',
  ]);
  await expect(status(page, '1 file attached.')).toBeVisible();
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, 'good')).toBeVisible();
  expect(stored(userDataDir)).toHaveLength(2);

  // The next try takes the sentences away.
  await attachButton(page).setInputFiles([put(desktop, 'another.pdf', makePdf())]);
  await expect(cards(page)).toHaveCount(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('two drops in a row are both attached, and a title and assignment are saved as she goes', async ({ launchApp, desktop }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, PASSCODE);
  const { ana } = await withStudent(page);
  const first = put(desktop, 'one.png', noise(400, 300));
  const second = put(desktop, 'two.pdf', makePdf());
  await drop(page, [first], { release: false });
  await expect(page.getByText('Drop to attach to this student')).toBeVisible();
  await drop(page, [first]);
  await drop(page, [second]);
  await expect(page.getByText('Drop to attach to this student')).toHaveCount(0);
  await expect(status(page, '2 files attached.')).toBeVisible();
  await expect(cards(page)).toHaveCount(2);

  const one = card(page, 'one');
  await expect(one.getByLabel('Assignment').locator('option')).toHaveText(['None', /Cell model|Enzyme lab/, /Cell model|Enzyme lab/]);
  await one.getByLabel('Assignment').selectOption('Cell model');
  await one.getByLabel('Title').fill('Cell, first try');
  // Locked at once: what she typed is saved as the field is left.
  await lockNow(page);
  await unlock(page, PASSCODE);
  await open(page, ana);
  const renamed = card(page, 'Cell, first try');
  await expect(renamed.getByLabel('Title')).toHaveValue('Cell, first try');
  await expect(renamed.getByLabel('Assignment').locator('option:checked')).toHaveText('Cell model');

  await renamed.getByLabel('Title').fill('');
  await expect(renamed.getByRole('alert')).toHaveText('Type a title.');
  await renamed.getByLabel('Title').fill('Cell');
  await expect(card(page, 'Cell').getByRole('alert')).toHaveCount(0);
});

test('deleting asks first, removes the files and keeps the keyboard in place', async ({ launchApp, userDataDir, desktop }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, PASSCODE);
  await withStudent(page);
  await attachButton(page).setInputFiles([put(desktop, 'poster.pdf', makePdf())]);
  await isLoaded(page, 'poster');
  expect(stored(userDataDir)).toHaveLength(2);
  // A title that is typed just before goes with it, without a word about it.
  await card(page, 'poster').getByLabel('Title').fill('');

  const remove = card(page, 'poster').getByRole('button', { name: 'Delete', exact: true });
  await remove.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alertdialog')).toContainText('Delete “poster”?');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(remove).toBeFocused();

  await page.keyboard.press('Enter');
  await button(page, 'Delete work sample').click();
  await expect(cards(page)).toHaveCount(0);
  await expect(status(page, 'Work sample deleted.')).toBeVisible();
  await expect(attachButton(page)).toBeFocused();
  expect(stored(userDataDir)).toEqual([]);
  await expect(page.getByText('was not saved')).toHaveCount(0);
});

test('a photo of 12 megapixels is made smaller, and goes to its student when she has left the page', async ({ launchApp, desktop }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, PASSCODE);
  const { ana, bo } = await withStudent(page);
  const photo = put(desktop, 'photo.png', noise(4000, 3000));
  expect(statSync(photo).size).toBeGreaterThan(10 * MB);
  await drop(page, [photo, put(desktop, 'notes.pdf', 'only text')]);
  await expect(status(page, 'Attaching 2 files…')).toBeVisible();
  await open(page, bo);
  await expect(page.getByText('A work sample could not be attached. Open the page of that student to see why.')).toBeVisible();
  await expect(cards(page)).toHaveCount(0);

  await open(page, ana);
  await expect(page.getByRole('alert')).toContainText('notes.pdf: This kind of file cannot be used.');
  await expect(page.getByText('Open the page of that student')).toHaveCount(0);
  await isLoaded(page, 'photo');
  const [{ id }] = await invoke(page, 'samples:list', { studentId: ana });
  const size = await page.evaluate(async (sampleId) => {
    const image = await createImageBitmap(new Blob([await (window as any).th.invoke('samples:bytes', { id: sampleId })]));
    return [image.width, image.height];
  }, id);
  expect(size).toEqual([2000, 1500]);
});

test('a lock in the middle of attaching leaves whole samples only, and says so', async ({ launchApp, userDataDir, desktop }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, PASSCODE);
  const { ana } = await withStudent(page);
  await drop(page, [1, 2, 3, 4].map((n) => put(desktop, `photo ${n}.png`, noise(2400, 1800))));
  await expect(status(page, 'Attaching')).toBeVisible();
  await lockNow(page);
  await unlock(page, PASSCODE);
  await expect(page.getByText('The app locked while work samples were being attached.')).toBeVisible();
  await open(page, ana);
  const count = (await invoke(page, 'samples:list', { studentId: ana })).length;
  expect(count).toBeLessThan(4);
  await expect.poll(() => stored(userDataDir).length).toBe(count * 2);

  await attachButton(page).setInputFiles([put(desktop, 'again.pdf', makePdf())]);
  await expect(card(page, 'again')).toBeVisible();
  await expect(page.getByText('The app locked while')).toHaveCount(0);
});

test('a sample of the practice class gets its thumbnail when it is first shown', async ({ launchApp, userDataDir, desktop }) => {
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, PASSCODE);
  await loadPractice(page);
  const thumbs = () => stored(userDataDir).filter((name) => name.endsWith('.thumb.tha'));
  expect(thumbs()).toEqual([]);
  const students: { id: string; name: string }[] = await invoke(page, 'students:list');
  const { id } = students.find(({ name }) => name === 'Priya Raman')!;
  await open(page, id);
  await expect(cards(page)).toHaveCount(3);
  await isLoaded(page, 'From gene to trait poster');
  await expect.poll(() => thumbs().length).toBe(3);
  await expect(card(page, 'From gene to trait poster').getByLabel('Assignment').locator('option:checked')).not.toHaveText('None');

  // One whose file is damaged says so, and the others still show.
  const [{ id: damaged, title }] = await invoke(page, 'samples:list', { studentId: id });
  await goTo(page, 'Classes');
  writeFileSync(path.join(userDataDir, 'attachments', `${damaged}.tha`), 'damaged');
  writeFileSync(path.join(userDataDir, 'attachments', `${damaged}.thumb.tha`), 'damaged');
  await open(page, id);
  await expect(card(page, title).getByText('This work sample could not be opened.')).toBeVisible();
  await expect(cards(page).getByRole('img')).toHaveCount(2);

  // The timeline is long, and what came of a drop at the top of the page is said below it.
  await page.getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded();
  await expect(attachButton(page)).not.toBeInViewport();
  await drop(page, [put(desktop, 'good.pdf', makePdf())]);
  await expect(status(page, '1 file attached.')).toBeInViewport();
});

test('a HEIC photo taken sideways shows upright', async ({ launchApp, desktop }) => {
  test.skip(process.platform !== 'darwin', 'Only a Mac can read HEIC.');
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, PASSCODE);
  const { ana } = await withStudent(page);
  const convert = (format: string, from: string, to: string) => {
    execFileSync('/usr/bin/sips', ['-s', 'format', format, from, '--out', path.join(desktop, to)], { stdio: 'ignore' });
    return path.join(desktop, to);
  };
  const plain = readFileSync(convert('jpeg', put(desktop, 'flat.png', redAndBlue(1200, 800)), 'flat.jpg'));
  // A camera's mark that the picture is to be turned a quarter clockwise to be seen.
  const mark = [0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
  const marked = put(desktop, 'marked.jpg', Buffer.concat([plain.subarray(0, 2), Buffer.from(mark), plain.subarray(2)]));
  await drop(page, [convert('heic', marked, 'photo.heic')]);
  await isLoaded(page, 'photo');

  const [{ id }] = await invoke(page, 'samples:list', { studentId: ana });
  const look = await page.evaluate(async (sampleId) => {
    const image = await createImageBitmap(new Blob([await (window as any).th.invoke('samples:bytes', { id: sampleId })]));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const colour = (y: number) => {
      const [red, , blue] = context.getImageData(image.width / 2, image.height * y, 1, 1).data;
      return red > blue ? 'red' : 'blue';
    };
    return { upright: image.height > image.width, top: colour(0.2), bottom: colour(0.8) };
  }, id);
  expect(look).toEqual({ upright: true, top: 'red', bottom: 'blue' });
});

test('a HEIC photo is refused where it cannot be read', async ({ launchApp, desktop }) => {
  test.skip(process.platform === 'darwin', 'A Mac can read HEIC.');
  const ctx = await launchApp();
  const { page } = ctx;
  await completeFirstRun(ctx, PASSCODE);
  await withStudent(page);
  await drop(page, [put(desktop, 'photo.jpg', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(40)]))]);
  await expect(page.getByRole('alert')).toHaveText(
    'photo.jpg: HEIC photos can only be read on a Mac. Save the photo as a JPEG, and add that.',
  );
});
