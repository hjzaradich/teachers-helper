import { BrowserWindow, dialog, type OpenDialogOptions, type WebContents } from 'electron';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { RESULT_MAX_BYTES } from '../../handoff/formats';
import { PlainError } from '../../plain-error';
import { codeOf } from './folder';

/** Lets her choose the file with an answer, and gives its path, or null if she chose none. */
export async function chooseAnswer(page: WebContents): Promise<string | null> {
  const title = "Choose the file with Claude's answer";
  const options: OpenDialogOptions = {
    title,
    message: title, // a Mac shows this and not the title
    properties: ['openFile'],
  };
  const win = BrowserWindow.fromWebContents(page);
  const { canceled, filePaths } = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options));
  return canceled ? null : (filePaths[0] ?? null);
}

/** What is in the file. Of one that is too big only so much that this shows. */
export async function readAnswer(path: string): Promise<Uint8Array> {
  try {
    // So that something that is no file, such as a pipe, cannot hold it up.
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const found = await file.stat();
      if (!found.isFile()) throw new Error('It is not a file');
      const bytes = Buffer.alloc(Math.min(found.size, RESULT_MAX_BYTES + 1));
      let length = 0;
      while (length < bytes.length) {
        const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      return bytes.subarray(0, length);
    } finally {
      await file.close();
    }
  } catch (error) {
    console.error('An answer that she chose could not be read:', codeOf(error));
    throw new PlainError('That file could not be read. Check that it is still there, then choose it again.');
  }
}
