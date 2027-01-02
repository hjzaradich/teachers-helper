export interface PageSize {
  width: number;
  height: number;
}

// A PDF counts in points, of which 72 make an inch. The screen counts 96 to the inch.
const PER_POINT = 96 / 72;

/** How large each page of a PDF is on paper, in the pixels of a style. Rejects if it cannot be read. */
export async function pdfSizes(bytes: Uint8Array): Promise<PageSize[]> {
  const { getDocumentProxy } = await import('unpdf');
  // A copy, because the reader takes the buffer it is given for itself.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const sizes: PageSize[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const { width, height } = (await pdf.getPage(number)).getViewport({ scale: PER_POINT });
      sizes.push({ width, height });
    }
    return sizes;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
