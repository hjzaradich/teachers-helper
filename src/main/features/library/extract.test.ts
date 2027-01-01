import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { plain } from '../../../shared/library/match';
import { extractText, MAX_TEXT } from './extract';

const sample = (name: string) => join(__dirname, 'samples', name);
const read = async (path: string) => plain((await extractText(path))!);

let dir: string;
beforeAll(async () => void (dir = await mkdtemp(join(tmpdir(), 'th-extract-'))));
afterAll(() => rm(dir, { recursive: true, force: true }));

async function make(name: string, content: string | Uint8Array): Promise<string> {
  await writeFile(join(dir, name), content);
  return join(dir, name);
}

it('reads each type', async () => {
  for (const f of ['a.pdf', 'a.docx', 'a.pptx', 'a.txt', 'a.html']) expect(plain((await extractText(sample(f)))!), f).toContain('osmosis moves water across a membrane');
  expect(await extractText(sample('a.png'))).toBeNull();
  // With macros, and a show that starts by itself: the same inside.
  for (const [f, name] of [['a.docx', 'macros.docm'], ['a.pptx', 'macros.pptm'], ['a.pptx', 'Show.PPSX']]) {
    expect(await extractText(await make(name, readFileSync(sample(f)))), name).toBe(await extractText(sample(f)));
  }
});

it('keeps words in different paragraphs, cells and slides apart, and drops markup', async () => {
  expect(plain((await extractText(sample('table.docx')))!)).toContain('tube one tube two');
  expect(await extractText(sample('a.html'))).not.toMatch(/<|function/);
});

it('reads all pages of a PDF', async () => {
  expect(await read(sample('a.pdf'))).toBe('osmosis moves water across a membrane from low to high solute. the second page is about diffusion.');
});

it('reads what Word shows: headers, notes, tabs and breaks, and nothing that was deleted', async () => {
  expect(await read(sample('a.docx'))).toBe(
    'osmosis moves water across a membrane & back. before the tab after the tab after the break kept made-up cell unit a note on aquaporins',
  );
});

it('reads slides and notes in order, and no layouts', async () => {
  expect(await read(sample('a.pptx'))).toBe(
    'osmosis moves water across a membrane next slide line one line two the last slide ask what a turgid cell is',
  );
});

it('reads a web page', async () => {
  expect(await extractText(sample('a.html'))).toContain('café α\nnew line');
  expect(await read(sample('a.html'))).toBe(
    'cells & water transport osmosis moves water across a membrane. tube one tube two co2 cafe α new line',
  );
  const odd = await make('odd.HTM', "<p title=it's>One</p>a < b &amp;lt; &nope; &#0;<script>never closed <p>x</p>");
  expect(await read(odd)).toBe('one a < b &lt; &nope; &#0;');
  const stray = await make('stray.html', `<p title=it's>One</p><p title = "a > b" class='c>d'>Two</p><p title=it's>mem<!-- -->brane</p><!--><p>three</p><!---><p>four</p><!-- five --><p title="never closed>Three</p>`);
  expect(await read(stray)).toBe('one two membrane three four three');
});

it('reads a text box in Word once', async () => {
  const box = '<w:p><w:r><w:t>Box</w:t></w:r></w:p>';
  const xml = `<w:document><w:p><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback>${box}</mc:Fallback></mc:AlternateContent><w:r><w:t/><w:t>After</w:t></w:r></w:p></w:document>`;
  expect(await read(await make('box.docx', zipSync({ 'word/document2.xml': strToU8(xml) })))).toBe('box after');
});

it('reads text in the encodings of Mac and Windows', async () => {
  expect(await extractText(await make('a.md', '\ufeffGénétique'))).toBe('Génétique');
  expect(await extractText(await make('b.csv', Buffer.from('\ufeffGénétique', 'utf16le')))).toBe('Génétique');
  expect(await extractText(await make('c.txt', Buffer.from('\ufeffGénétique', 'utf16le').swap16()))).toBe('Génétique');
  expect(await extractText(await make('d.txt', Uint8Array.of(0x93, 0x47, 0xe9, 0x6e, 0x65, 0x94, 0x20, 0xe9)))).toBe('“Géne” é');
});

it('keeps two million characters', async () => {
  const text = await extractText(await make('long.txt', `a${'é'.repeat(MAX_TEXT * 2)}`));
  expect(text).toHaveLength(MAX_TEXT);
  expect(text!.endsWith('éé')).toBe(true);
});

it('rejects what it cannot read', async () => {
  for (const f of ['locked.pdf', 'damaged.docx', 'not-there.pdf']) await expect(extractText(sample(f)), f).rejects.toThrow();
  await expect(extractText(await make('x.pdf', 'not a PDF'))).rejects.toThrow();
  await expect(extractText(await make('x.docx', zipSync({ 'other.xml': strToU8('<a/>') })))).rejects.toThrow();
  await expect(extractText(await make('x.pptx', ''))).rejects.toThrow();
});

it('leaves a document that is a folder alone', async () => {
  await mkdir(join(dir, 'Cells.key'));
  expect(await extractText(join(dir, 'Cells.key'))).toBeNull();
});

/** The file with another unpacked size stated for its only part. */
function stating(file: Uint8Array, size: number): Uint8Array {
  const bytes = Buffer.from(file);
  bytes.writeUInt32LE(size, bytes.indexOf('PK\x01\x02') + 24);
  return bytes;
}

it('refuses a part over 100 MB without unpacking it, and one that states too small a size', async () => {
  const xml = (words: number) => strToU8(`<w:p><w:t>${'cell wall '.repeat(words)}</w:t></w:p>`);
  const big = zipSync({ 'word/document.xml': xml(11_000_000) });
  expect(big.length).toBeLessThan(2_000_000);
  await expect(extractText(await make('big.docx', big))).rejects.toThrow('Too large to unpack');
  const small = zipSync({ 'word/document.xml': xml(100) });
  expect(await read(await make('fine.docx', small))).toMatch(/^cell wall/);
  await expect(extractText(await make('lies.docx', stating(small, 500)))).rejects.toThrow('Part of the file is missing');
  // A part that is stored as it is ignores the stated size.
  const stored = zipSync({ 'word/document.xml': xml(11_000_000) }, { level: 0 });
  await expect(extractText(await make('stored.docx', stating(stored, 5)))).rejects.toThrow('Too large to unpack');
  // A large part that is not needed is no reason to refuse.
  const picture = zipSync({ 'word/media/a.bmp': new Uint8Array(101 * 1024 * 1024), 'word/document.xml': xml(1) });
  expect(await read(await make('picture.docx', picture))).toBe('cell wall');
}, 20_000); // packs and unpacks some 300 MB

it('does not slow down on files that are badly made', async () => {
  const start = performance.now();
  for (const piece of ['<a ', '<a "', '<a x="', '<a x=">', '<!', '<!--', '</script ', '<script>', '<']) {
    await extractText(await make('bad.html', piece.repeat(200_000)));
    const part = zipSync({ 'word/document.xml': strToU8(`<w:p>${piece.repeat(200_000)}</w:p>`) });
    await extractText(await make('bad.docx', part)).catch(() => {});
  }
  expect(performance.now() - start).toBeLessThan(5000);
});
