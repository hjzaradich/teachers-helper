export interface PageSize {
  width: number;
  height: number;
}

// A PDF counts in points, of which 72 make an inch. The screen counts 96 to the inch.
const PER_POINT = 96 / 72;

const LETTER: PageSize = { width: 816, height: 1056 };

/**
 * How large each page of a PDF is on paper, in the pixels of a style. A page that is damaged gets the size of the one
 * before it, so that the others can still be shown. Rejects if the PDF cannot be read at all.
 */
export async function pdfSizes(bytes: Uint8Array): Promise<PageSize[]> {
  const { getDocumentProxy } = await import('unpdf');
  // A copy, because the reader takes the buffer it is given for itself.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const sizes: PageSize[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number).catch(() => null);
      sizes.push(page?.getViewport({ scale: PER_POINT }) ?? sizes.at(-1) ?? LETTER);
    }
    return sizes;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
