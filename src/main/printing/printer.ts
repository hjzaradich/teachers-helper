import { BrowserWindow, dialog, type SaveDialogOptions, type WebContents, type WebContentsPrintOptions } from 'electron';
import { access } from 'node:fs/promises';
import { atMost } from '../at-most';
import { cleanName, shortened, withoutEnd } from '../file-name';
import { PlainError } from '../plain-error';
import { addPrintPage } from '../security/app-protocol';
import { APP_PARTITION } from '../security/app-session';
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

interface FileType {
  extension: 'pdf' | 'csv';
  /** What it is called in the save window and in an error: "The <kind> could not be saved." */
  kind: string;
}

const PDF: FileType = { extension: 'pdf', kind: 'PDF' };

export interface FileToSave extends FileType {
  extension: 'csv';
  /** What the suggested name is made from. */
  title: string;
  bytes: Buffer;
}

interface PrinterOptions {
  mainWindow(): BrowserWindow | null;
  /** Keeps a quit waiting until the work has ended. */
  holdQuit<T>(work: Promise<T>): Promise<T>;
}

// A quit waits for a PDF that is being saved, and then still has to make its backup. Both share
// BACKUP_LIMIT_MS, so this has to stay well under it.
const PDF_LIMIT_MS = 10_000;

// Without the ending. File systems allow 255 bytes. This leaves room for " (2)".
const MAX_NAME_BYTES = 236;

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
    if (to === 'file') return { savedAs: await this.save(doc.title, PDF, () => this.pdf(doc)) };
    await inHiddenWindow(doc, async (page) => {
      const problem = await askToPrint(page, { pageSize: 'Letter', landscape: doc.landscape });
      if (problem !== null) throw new Error(problem);
    });
    return { savedAs: null };
  }

  /** Asks where to save a file other than a PDF. `savedAs` is null if she closed the window without saving. */
  async saveFile({ title, bytes, ...type }: FileToSave): Promise<{ savedAs: string | null }> {
    if (testHooks) {
      testHooks.files.push({ title, base64: bytes.toString('base64') });
      return { savedAs: null };
    }
    return { savedAs: await this.save(title, type, async () => bytes) };
  }

  private async save(title: string, type: FileType, make: () => Promise<Buffer>): Promise<string | null> {
    const options: SaveDialogOptions = {
      defaultPath: fileName(title, type.extension),
      filters: [{ name: type.kind, extensions: [type.extension] }],
    };
    const win = this.options.mainWindow();
    const { canceled, filePath } = await (win
      ? dialog.showSaveDialog(win, options)
      : dialog.showSaveDialog(options));
    if (canceled || !filePath) return null;
    const path = await withExtension(filePath, type.extension);
    // All of it, so that a quit right after Save does not lose the file.
    await this.options.holdQuit(make().then((bytes) => write(path, bytes, type.kind)));
    return path;
  }
}

async function write(path: string, bytes: Buffer, kind: string): Promise<void> {
  try {
    await writeChosenFile(path, bytes);
  } catch (error) {
    // Only the code: the message holds the title and her home folder.
    console.error(`A ${kind} could not be saved:`, (error as NodeJS.ErrnoException).code);
    throw new PlainError(`The ${kind} could not be saved. Choose another folder, or try again.`);
  }
}

/** Adds the ending that a save window on Linux leaves out, unless that would replace a file she was not asked about. */
async function withExtension(path: string, extension: string): Promise<string> {
  if (path.toLowerCase().endsWith(`.${extension}`)) return path;
  const named = `${path}.${extension}`;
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
    webPreferences: {
      partition: APP_PARTITION,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      javascript: false,
    },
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

const fileName = (title: string, extension: string): string =>
  `${withoutEnd(shortened(cleanName(title, ' '), MAX_NAME_BYTES)) || 'Document'}.${extension}`;

/** A file name for a document. */
export const pdfName = (title: string): string => fileName(title, 'pdf');
