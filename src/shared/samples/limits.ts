// What a work sample may be, and how it is said when one is not. The window checks it to tell her soon, and the main
// process checks it again before anything is kept.

/** Of a file that is kept, in MB. */
export const MAX_SAMPLE_MB = 10;
export const MAX_SAMPLE_BYTES = MAX_SAMPLE_MB * 1024 * 1024;
export const TOO_LARGE = `This file is larger than ${MAX_SAMPLE_MB} MB. Make a smaller copy, and add that.`;
export const WRONG_TYPE = 'This kind of file cannot be used. Add a picture (PNG, JPEG or HEIC) or a PDF.';
