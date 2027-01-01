import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { unzipSync } from 'fflate';

/** As much of one file's text as is kept. */
export const MAX_TEXT = 2_000_000;
/** As much as is unpacked from one Word or PowerPoint file. Its text is a small part of this. */
const MAX_UNPACKED = 100 * 1024 * 1024;

const READERS: Record<string, (path: string) => Promise<string>> = {
  '.pdf': readPdf,
  '.docx': readWord,
  '.pptx': readPowerPoint,
  '.txt': readPlainText,
  '.md': readPlainText,
  '.csv': readPlainText,
  '.html': readHtml,
  '.htm': readHtml,
};

const typeOf = (path: string): string => extname(path).toLowerCase();

export const canRead = (path: string): boolean => Object.hasOwn(READERS, typeOf(path));

/**
 * The text in a file, or null for a type that is not read. Rejects if the file is damaged or has a password.
 * What is not text, such as a scanned page, is not in it.
 */
export async function extractText(path: string): Promise<string | null> {
  if (!canRead(path)) return null;
  const text = await READERS[typeOf(path)](path);
  // Written out anew, because a part of a long string keeps all of it in memory.
  return text.length > MAX_TEXT ? Buffer.from(text.slice(0, MAX_TEXT)).toString() : text;
}

async function readPdf(path: string): Promise<string> {
  const data = new Uint8Array(await readFile(path));
  // Loaded only when there is a PDF, because it is large.
  const { extractText: textOf, getDocumentProxy } = await import('unpdf');
  // 0: its warnings could name what is in the file.
  const pdf = await getDocumentProxy(data, { verbosity: 0 });
  try {
    let text = '';
    for (let page = 1; page <= pdf.numPages && text.length < MAX_TEXT; page++) {
      text += `${(await textOf(pdf, { pages: [page] })).text.join('')}\n`;
      // Between pages a search can be answered.
      await setImmediate();
    }
    return text;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

// Word's page on the web sometimes calls the main part document2.xml.
const WORD_PART = /^word\/(document|header|footer|footnotes|endnotes)\d*\.xml$/;
const SLIDE_PART = /^ppt\/(slides\/slide|notesSlides\/notesSlide)(\d+)\.xml$/;

async function readWord(path: string): Promise<string> {
  const parts = unzip(await readFile(path), WORD_PART);
  const isMain = (name: string) => name.startsWith('word/document');
  if (!parts.some(([name]) => isMain(name))) throw new Error('Not a Word document');
  return textOfParts(parts.sort(([a], [b]) => Number(isMain(b)) - Number(isMain(a))));
}

/** The slides by their number, then the notes by theirs. */
async function readPowerPoint(path: string): Promise<string> {
  const parts = unzip(await readFile(path), SLIDE_PART);
  const place = (name: string) => Number(SLIDE_PART.exec(name)![2]) + (name.startsWith('ppt/notes') ? 1e9 : 0);
  return textOfParts(parts.sort(([a], [b]) => place(a) - place(b)));
}

/**
 * Unpacks only the parts that are wanted. No more memory is used than the sizes stated in the file, so one that
 * states too little is cut short, and then refused by `textOfParts`.
 */
function unzip(file: Uint8Array, wanted: RegExp): [string, Uint8Array][] {
  let unpacked = 0;
  const parts = unzipSync(file, {
    filter: ({ name, originalSize }) => {
      if (!wanted.test(name)) return false;
      unpacked += originalSize;
      if (unpacked > MAX_UNPACKED) throw new Error('Too large to unpack');
      return true;
    },
  });
  return Object.entries(parts);
}

function textOfParts(parts: [string, Uint8Array][]): string {
  let text = '';
  for (const [, bytes] of parts) {
    if (text.length > MAX_TEXT) break;
    const xml = decode(bytes);
    if (!/>\s*$/.test(xml.slice(-100))) throw new Error('Part of the file is missing');
    text += `${textOfXml(xml)}\n`;
  }
  return text;
}

// A quoted value may hold a '>'.
const TAG_REST = String.raw`[^"'>]*(?:(?:"[^"]*"|'[^']*')[^"'>]*)*>`;
const XML_PIECE = new RegExp(String.raw`<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)(?:[\w.-]+:)?([\w.-]+)${TAG_REST}|<[^>]*>|([^<]+)`, 'g');
const IN_PLACE_OF: Record<string, string> = { tab: '\t', ptab: '\t', br: '\n', cr: '\n', noBreakHyphen: '-', softHyphen: '\u00ad' };

/** What is shown in a part of a Word or PowerPoint file. Both keep it in `t` elements, in paragraphs called `p`. */
function textOfXml(xml: string): string {
  let text = '';
  let shown = false;
  let fallback = 0; // a second copy of a text box, for old versions of Office
  for (const [piece, cdata, close, name, characters] of xml.matchAll(XML_PIECE)) {
    if (name === undefined) {
      if (shown && fallback === 0) text += cdata ?? decodeEntities(characters ?? '');
    } else if (name === 'Fallback') {
      if (!piece.endsWith('/>')) fallback += close ? -1 : 1;
    } else if (fallback > 0) {
      continue;
    } else if (name === 't') {
      shown = !close && !piece.endsWith('/>');
    } else if (name === 'p') {
      text += '\n';
    } else if (!close && Object.hasOwn(IN_PLACE_OF, name)) {
      text += IN_PLACE_OF[name];
    }
  }
  return text;
}

async function readPlainText(path: string): Promise<string> {
  const bytes = await readFile(path);
  // No character takes more than four bytes.
  return decode(bytes.subarray(0, MAX_TEXT * 4), bytes.length > MAX_TEXT * 4);
}

// What is left out with all that is in it, and every tag. A tag with an odd quote in it ends at the first '>'.
const HTML_TAG = new RegExp(
  String.raw`<!--[\s\S]*?(?:-->|$)|<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)|<\/?([a-z][a-z0-9]*)(?:${TAG_REST}|[^>]*>)|<[!?][^>]*>`,
  'gi',
);
/** Tags that can stand inside a word. Every other one keeps words apart. */
const INSIDE_WORDS =
  /^(a|abbr|b|big|bdi|bdo|cite|code|del|dfn|em|font|i|ins|kbd|mark|q|s|samp|small|span|strike|strong|sub|sup|tt|u|var|wbr)$/i;

async function readHtml(path: string): Promise<string> {
  const html = decode(await readFile(path));
  return decodeEntities(html.replace(HTML_TAG, (_, _hidden, tag?: string) => (tag && INSIDE_WORDS.test(tag) ? '' : '\n')));
}

/** UTF-8, or UTF-16 if it says so at the start, or else what Windows used before. */
function decode(bytes: Uint8Array, cutShort = false): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    // `stream` allows a last character that was cut in half.
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: cutShort });
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', shy: '\u00ad',
  lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·', deg: '°', micro: 'µ', plusmn: '±', times: '×',
  divide: '÷', minus: '−', asymp: '≈', ne: '≠', le: '≤', ge: '≥', rarr: '→', larr: '←', harr: '↔', uarr: '↑', darr: '↓',
  frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³', copy: '©', reg: '®', trade: '™', iexcl: '¡', iquest: '¿',
  szlig: 'ß', aelig: 'æ', AElig: 'Æ', oelig: 'œ', OElig: 'Œ', oslash: 'ø', Oslash: 'Ø',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ', Sigma: 'Σ', omega: 'ω', Omega: 'Ω',
};
const ACCENTS: Record<string, string> = {
  acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', cedil: '\u0327', ring: '\u030a', caron: '\u030c',
};

function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+\d*));/gi, (entity, decimal?: string, hex?: string, name?: string) => {
    if (name === undefined) {
      const code = decimal ? Number(decimal) : parseInt(hex!, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    if (Object.hasOwn(ENTITIES, name)) return ENTITIES[name];
    const accented = /^([a-z])(acute|grave|circ|uml|tilde|cedil|ring|caron)$/i.exec(name);
    return accented && Object.hasOwn(ACCENTS, accented[2]) ? (accented[1] + ACCENTS[accented[2]]).normalize('NFC') : entity;
  });
}
