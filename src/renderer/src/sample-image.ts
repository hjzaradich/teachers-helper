// Gets a work sample ready in the window, where the pictures can be decoded and PDFs drawn.
// Nothing here touches the disk. The messages of the errors are for her to read.
import { BAD_PDF, BAD_PICTURE, LOCKED_PDF, MAX_SIDE } from '../../shared/samples/limits';

const THUMB_SIDE = 600;
const JPEG_QUALITY = 0.85;

/** The picture as an upright JPEG no longer than 2000 pixels, and its thumbnail. */
export async function prepareImage(bytes: Blob): Promise<{ bytes: Uint8Array; thumb: Uint8Array }> {
  const image = await createImageBitmap(bytes, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error(BAD_PICTURE);
  });
  try {
    return { bytes: await shrink(image, MAX_SIDE), thumb: await shrink(image, THUMB_SIDE) };
  } finally {
    image.close();
  }
}

/** A JPEG of the first page. */
export function pdfThumb(bytes: Uint8Array): Promise<Uint8Array> {
  return withPdf(bytes, async (pdf) => {
    const canvas = document.createElement('canvas');
    await draw(pdf, 1, canvas, ({ width, height }) => THUMB_SIDE / Math.max(width, height));
    const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', JPEG_QUALITY));
    if (!jpeg) throw new Error(BAD_PDF);
    return new Uint8Array(await jpeg.arrayBuffer());
  });
}

/** Draws a page, counted from 1, on a canvas that becomes `width` pixels wide. */
export function drawPdfPage(
  bytes: Uint8Array,
  page: number,
  canvas: HTMLCanvasElement,
  width: number,
): Promise<{ pages: number }> {
  return withPdf(bytes, async (pdf) => {
    await draw(pdf, page, canvas, (natural) => width / natural.width);
    return { pages: pdf.numPages };
  });
}

async function shrink(image: ImageBitmap, side: number): Promise<Uint8Array> {
  const scale = Math.min(1, side / Math.max(image.width, image.height));
  const size = (length: number) => Math.max(1, Math.round(length * scale));
  const canvas = new OffscreenCanvas(size(image.width), size(image.height));
  const context = canvas.getContext('2d')!;
  // A JPEG has no transparency, and what was see-through would come out black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  return new Uint8Array(await jpeg.arrayBuffer());
}

type Pdf = Awaited<ReturnType<(typeof import('unpdf'))['getDocumentProxy']>>;

/** Opens a PDF for `work`, and closes it again. */
export async function openPdf<T>(bytes: Uint8Array, work: (pdf: Pdf) => Promise<T>): Promise<T> {
  // Loaded when first needed: it is large, and most screens have no PDF.
  const { getDocumentProxy } = await import('unpdf');
  // A copy, because the reader takes the buffer it is given for itself.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    return await work(pdf);
  } finally {
    await pdf.loadingTask.destroy();
  }
}

async function withPdf<T>(bytes: Uint8Array, work: (pdf: Pdf) => Promise<T>): Promise<T> {
  const { registerImageDecoders } = await import('unpdf');
  // Without them a black and white scan draws as an empty page, and says nothing.
  registerImageDecoders();
  try {
    return await openPdf(bytes, work);
  } catch (error) {
    console.error('A PDF could not be shown', (error as Error).name);
    throw new Error((error as Error).name === 'PasswordException' ? LOCKED_PDF : BAD_PDF, { cause: error });
  }
}

async function draw(
  pdf: Pdf,
  number: number,
  canvas: HTMLCanvasElement,
  scaleFor: (natural: { width: number; height: number }) => number,
): Promise<void> {
  const page = await pdf.getPage(number);
  const viewport = page.getViewport({ scale: scaleFor(page.getViewport({ scale: 1 })) });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
}
