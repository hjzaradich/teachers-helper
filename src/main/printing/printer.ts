/* eslint-disable @typescript-eslint/no-unused-vars -- nothing is built yet */
import type { SafeHtml } from './html';

export interface PrintDoc {
  /** Also the file name that is suggested for a PDF. */
  title: string;
  body: SafeHtml;
  landscape?: boolean;
}

/** Turns documents into paper or PDF. */
export class Printer {
  async pdf(_doc: PrintDoc): Promise<Buffer> {
    throw new Error('not built yet');
  }

  /** `savedAs` is null if it was printed, or if she closed the window without saving. */
  async output(_doc: PrintDoc, _to: 'printer' | 'file'): Promise<{ savedAs: string | null }> {
    throw new Error('not built yet');
  }
}
