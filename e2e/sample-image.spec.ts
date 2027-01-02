// The window's preparation of pictures and PDFs, run in the app's own window, under its content policy.
// No screen uses it yet, so the module is built here and put into the window, not into the app.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { build } from 'vite';
import { expect, test } from './fixtures';

let bundle = '';
test.beforeAll(async () => {
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: path.resolve(__dirname, '../src/renderer/src/sample-image.ts'),
        formats: ['iife'],
        name: 'sampleImage',
      },
    },
  });
  const [{ output }] = built as unknown as { output: { code: string }[] }[];
  bundle = output[0].code;
});

async function open(launchApp: () => Promise<{ page: Page }>): Promise<Page> {
  const { page } = await launchApp();
  await page.evaluate(() => {
    const blocked: string[] = [];
    Object.assign(window, { blocked });
    document.addEventListener('securitypolicyviolation', (event) => blocked.push(`${event.violatedDirective} ${event.blockedURI}`));
  });
  await page.evaluate(`${bundle}\n;window.sampleImage = sampleImage;`);
  return page;
}

// Runs in the window: the size of a JPEG, and the colour at places given as fractions of it.
const LOOK = `window.look = async (bytes, places) => {
  const image = await createImageBitmap(new Blob([bytes]));
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const colours = places.map(([x, y]) => [...context.getImageData(Math.floor(x * image.width), Math.floor(y * image.height), 1, 1).data.slice(0, 3)]
    .map((value) => (value > 200 ? 'F' : value < 60 ? '0' : '?')).join(''));
  return { width: image.width, height: image.height, jpeg: bytes[0] === 0xff && bytes[1] === 0xd8, colours };
};`;

test('a photo taken sideways comes out upright and small enough', async ({ launchApp }) => {
  const page = await open(launchApp);
  await page.evaluate(LOOK);
  const result = await page.evaluate(async () => {
    const { sampleImage, look } = window as any;
    const canvas = new OffscreenCanvas(3000, 2000);
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#f00';
    context.fillRect(0, 0, 1500, 2000);
    context.fillStyle = '#00f';
    context.fillRect(1500, 0, 1500, 2000);
    const plain = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer());
    // A camera's mark that the picture is to be turned a quarter clockwise to be seen.
    const exif = [0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    const marked = new Blob([plain.slice(0, 2), new Uint8Array(exif), plain.slice(2)], { type: 'image/jpeg' });
    const { bytes, thumb } = await sampleImage.prepareImage(marked);
    const places = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
    return { bytes: await look(bytes, places), thumb: await look(thumb, places) };
  });
  const upright = ['F00', 'F00', '00F', '00F'];
  expect(result.bytes).toEqual({ width: 1333, height: 2000, jpeg: true, colours: upright });
  expect(result.thumb).toEqual({ width: 400, height: 600, jpeg: true, colours: upright });
});

test('a small picture keeps its size, and what was see-through turns white', async ({ launchApp }) => {
  const page = await open(launchApp);
  await page.evaluate(LOOK);
  const result = await page.evaluate(async () => {
    const { sampleImage, look } = window as any;
    const canvas = new OffscreenCanvas(100, 80);
    canvas.getContext('2d')!.fillRect(0, 0, 50, 80);
    const { bytes, thumb } = await sampleImage.prepareImage(await canvas.convertToBlob({ type: 'image/png' }));
    const places = [[0.25, 0.5], [0.75, 0.5]];
    const refused = await sampleImage.prepareImage(new Blob(['not a picture'])).catch((error: Error) => error.message);
    return { bytes: await look(bytes, places), thumb: await look(thumb, places), refused };
  });
  const expected = { width: 100, height: 80, jpeg: true, colours: ['000', 'FFF'] };
  expect(result).toEqual({ bytes: expected, thumb: expected, refused: 'That picture cannot be read. It may be damaged.' });
});

/** A made-up PDF: on each page a black square at the top left and a line of text. */
function pdf(pages: number, trailer = '', extra: string[] = []): number[] {
  const drawing = '0 0 0 rg 0 300 100 100 re f BT /F1 24 Tf 20 100 Td (A made-up lab report) Tj ET';
  const kids = Array.from({ length: pages }, (_, i) => `${4 + i} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`,
    ...Array.from(
      { length: pages },
      () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 3 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>',
    ),
    ...extra,
  ];
  let text = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = text.length;
    text += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = text.length;
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  text += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${trailer}>>\nstartxref\n${xref}\n%%EOF\n`;
  return [...Buffer.from(text, 'latin1')];
}

// Neither hex string matches any passcode, so the file asks for one.
const lockedPdf = () => {
  const hex = () => randomBytes(32).toString('hex');
  const id = randomBytes(16).toString('hex');
  return pdf(1, `/Encrypt 5 0 R /ID [<${id}> <${id}>] `, [`<< /Filter /Standard /V 1 /R 2 /P -4 /O <${hex()}> /U <${hex()}> >>`]);
};

test('a PDF gives a thumbnail of its first page, and draws any page', async ({ launchApp }) => {
  const page = await open(launchApp);
  await page.evaluate(LOOK);
  const result = await page.evaluate(async (data) => {
    const { sampleImage, look, blocked } = window as any;
    const bytes = new Uint8Array(data);
    const thumb = await look(await sampleImage.pdfThumb(bytes), [[0.15, 0.1], [0.9, 0.9]]);
    const canvas = document.createElement('canvas');
    const drawn = await sampleImage.drawPdfPage(bytes, 2, canvas, 900);
    const ink = canvas.getContext('2d')!.getImageData(0, 0, 900, 1200).data;
    // The line of text is in the lower part of the page, where nothing else is.
    let dark = 0;
    for (let i = 900 * 800 * 4; i < ink.length; i += 4) if (ink[i] < 100) dark++;
    // The bytes given are still whole, to be drawn again.
    return { thumb, drawn, width: canvas.width, height: canvas.height, text: dark > 200, left: bytes.length, blocked };
  }, pdf(2));
  expect(result.thumb).toEqual({ width: 450, height: 600, jpeg: true, colours: ['000', 'FFF'] });
  expect(result).toMatchObject({ drawn: { pages: 2 }, width: 900, height: 1200, text: true, left: pdf(2).length, });
  // The reader asks whether it may build code as it runs, not always in both ways. The policy says no, and
  // refuses nothing else.
  expect(['script-src eval', 'script-src wasm-eval']).toEqual(expect.arrayContaining(result.blocked));
});

/** One page with an 8 by 8 black picture on it, packed the way a black and white scanner packs one. */
function scannedPdf(): number[] {
  // Fax group 4: a first line that is all black, and seven more like it.
  const bits = `001${'00110101'}000101${'11'.repeat(7)}`.padEnd(32, '0');
  const hex = `${parseInt(bits, 2).toString(16).padStart(8, '0')}>`;
  const drawing = 'q 100 0 0 100 0 300 cm /Im Do Q';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << /XObject << /Im 5 0 R >> >> >>',
    `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`,
    `<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter [/ASCIIHexDecode /CCITTFaxDecode] /DecodeParms [null << /K -1 /Columns 8 /Rows 8 >>] /Length ${hex.length} >>\nstream\n${hex}\nendstream`,
  ];
  let text = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = text.length;
    text += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = text.length;
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  text += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return [...Buffer.from(text, 'latin1')];
}

test('a black and white scan shows its picture', async ({ launchApp }) => {
  const page = await open(launchApp);
  await page.evaluate(LOOK);
  const thumb = await page.evaluate(async (data) => {
    const { sampleImage, look } = window as any;
    return look(await sampleImage.pdfThumb(new Uint8Array(data)), [[0.15, 0.1], [0.9, 0.9]]);
  }, scannedPdf());
  expect(thumb).toMatchObject({ colours: ['000', 'FFF'] });
});

test('a locked or damaged PDF is refused with a sentence', async ({ launchApp }) => {
  const page = await open(launchApp);
  const refusals = await page.evaluate(
    async (files) => {
      const { sampleImage } = window as any;
      const why = (work: Promise<unknown>) => work.then(() => 'accepted', (error: Error) => error.message);
      return Promise.all(
        files.flatMap((data) => [
          why(sampleImage.pdfThumb(new Uint8Array(data))),
          why(sampleImage.drawPdfPage(new Uint8Array(data), 1, document.createElement('canvas'), 100)),
        ]),
      );
    },
    [lockedPdf(), [...Buffer.from('%PDF-1.4 and then nothing that makes sense')]],
  );
  const locked = 'That PDF is locked with a password. Save a copy without one, and add that.';
  const damaged = 'That PDF cannot be read. It may be damaged.';
  expect(refusals).toEqual([locked, locked, damaged, damaged]);
});
