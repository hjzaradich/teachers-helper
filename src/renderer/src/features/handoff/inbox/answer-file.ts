/** As big as an answer can be. The same number as RESULT_MAX_BYTES in the main process, which a test checks. */
export const MAX_ANSWER_BYTES = 2_000_000;

/** The text of a file for `handoff:importText`. The main process says what is wrong with it, if anything is. */
export async function textOfAnswer(file: Blob): Promise<string> {
  const bytes = await file.slice(0, MAX_ANSWER_BYTES + 1).arrayBuffer();
  // One that is too big is cut, maybe inside a letter. It must still be too big once it is text.
  if (bytes.byteLength > MAX_ANSWER_BYTES) return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  try {
    return new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }).decode(bytes);
  } catch {
    return ''; // no text, so no answer
  }
}
