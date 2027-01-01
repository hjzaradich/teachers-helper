import { BrowserWindow, dialog, type SaveDialogOptions, type WebContents, type WebContentsPrintOptions } from 'electron';
import { access } from 'node:fs/promises';
import { atMost } from '../at-most';
import { PlainError } from '../plain-error';
import { addPrintPage } from '../security/app-protocol';
import { installNavigationGuard } from '../security/navigation-guard';
import { testHooks } from '../test-hooks';
import { writeChosenFile } from '../vault/atomic-write';
import { breakLongRuns, html, styles, type SafeHtml } from './html';

export interface PrintDoc {
  /** The name of the PDF, and of the file that is suggested for it. It is not printed: put a heading in `body`. */
  title: string;
  /** See `html.ts` for the building blocks. */
  body: SafeHtml;
  landscape?: boolean;
}

interface PrinterOptions {
  mainWindow(): BrowserWindow | null;
  /** Keeps a quit waiting until the work has ended. */
  holdQuit<T>(work: Promise<T>): Promise<T>;
}

// A quit waits for a PDF that is being saved, and then still has to make its backup. Both share
// BACKUP_LIMIT_MS, so this has to stay well under it.
const PDF_LIMIT_MS = 10_000;

// File systems allow 255 bytes. This leaves room for " (2)".
const MAX_NAME_BYTES = 240;

/**
 * Turns documents into paper or PDF. Build the document inside `vault.read`, but call these outside
 * it: a save window can stay open for hours, and a lock waits for reads.
 */
export class Printer {
  constructor(private readonly options: PrinterOptions) {}

  async pdf(doc: PrintDoc): Promise<Buffer> {
    return inHiddenWindow(doc, (page) => page.printToPDF({ preferCSSPageSize: true }), PDF_LIMIT_MS);
  }

  /** `savedAs` is null if it was printed, or if she closed the window without saving. */
  async output(doc: PrintDoc, to: 'printer' | 'file'): Promise<{ savedAs: string | null }> {
    if (testHooks) {
      testHooks.pdfs.push({ title: doc.title, base64: (await this.pdf(doc)).toString('base64'), to });
      return { savedAs: null };
    }
    if (to === 'file') return { savedAs: await this.save(doc) };
    await inHiddenWindow(doc, async (page) => {
      const problem = await askToPrint(page, { pageSize: 'Letter', landscape: doc.landscape });
      if (problem !== null) throw new Error(problem);
    });
    return { savedAs: null };
  }

  private async save(doc: PrintDoc): Promise<string | null> {
    const options: SaveDialogOptions = {
      defaultPath: pdfName(doc.title),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    };
    const win = this.options.mainWindow();
    const { canceled, filePath } = await (win
      ? dialog.showSaveDialog(win, options)
      : dialog.showSaveDialog(options));
    if (canceled || !filePath) return null;
    const path = await withExtension(filePath);
    // All of it, so that a quit right after Save does not lose the file.
    await this.options.holdQuit(this.writePdf(doc, path));
    return path;
  }

  private async writePdf(doc: PrintDoc, path: string): Promise<void> {
    const bytes = await this.pdf(doc);
    try {
      await writeChosenFile(path, bytes);
    } catch (error) {
      // Only the code: the message holds the title and her home folder.
      console.error('A PDF could not be saved:', (error as NodeJS.ErrnoException).code);
      throw new PlainError('The PDF could not be saved. Choose another folder, or try again.');
    }
  }
}

/** Adds the .pdf that a save window on Linux leaves out, unless that would replace a file she was not asked about. */
async function withExtension(path: string): Promise<string> {
  if (/\.pdf$/i.test(path)) return path;
  const named = `${path}.pdf`;
  const taken = await access(named).then(() => true, () => false);
  return taken ? path : named;
}

/** Opens the print window for a page. The answer is what went wrong, or null. Closing it is not a failure. */
export async function askToPrint(page: WebContents, options: WebContentsPrintOptions = {}): Promise<string | null> {
  const problem = await new Promise<string | null>((done) =>
    page.print(options, (printed, reason) => done(printed ? null : reason)),
  );
  return problem !== null && /cancel/i.test(problem) ? null : problem;
}

// Nothing waits for this window: a lock goes on without it, and a quit closes it.
// Without a limit it may take as long as it likes: the print window stays open until she answers it.
async function inHiddenWindow<T>(
  doc: PrintDoc,
  use: (page: WebContents) => Promise<T>,
  limitMs?: number,
): Promise<T> {
  const served = addPrintPage(
    html`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${doc.title}</title>${styles(doc.landscape ?? false)}</head><body>${breakLongRuns(doc.body)}</body></html>`
      .text,
  );
  const win = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, javascript: false },
  });
  try {
    installNavigationGuard(win, () => {});
    const work = win.loadURL(served.url).then(() => use(win.webContents));
    if (limitMs !== undefined && !(await atMost(limitMs, work))) throw new Error('It took too long');
    return await work;
  } catch (error) {
    // The title stays out of the log.
    console.error('Printing failed', error);
    throw new PlainError('Printing did not work. Please try again.');
  } finally {
    served.remove();
    win.destroy();
  }
}

/** A file name for a document, without what a Mac or Windows refuses in one. */
export function pdfName(title: string): string {
  const clean = title
    // eslint-disable-next-line no-control-regex -- these are what has to go
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    // A dot in front hides the file, and Windows drops one at the end.
    .replace(/^[. ]+|[. ]+$/g, '');
  let name = '';
  // By whole characters as she sees them, so that an accent or emoji is not cut in two.
  for (const { segment } of new Intl.Segmenter().segment(clean)) {
    if (Buffer.byteLength(`${name}${segment}.pdf`) > MAX_NAME_BYTES) break;
    name += segment;
  }
  return `${name.trim() || 'Document'}.pdf`;
}
