import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { unzipSync } from 'fflate';

/** As much of one file's text as is kept. */
export const MAX_TEXT = 2_000_000;
/** The file may well have text, but is more than is looked into. */
export class TooLargeError extends Error {}

/** As much as is unpacked from one Word or PowerPoint file. Its text is a small part of this. */
const MAX_UNPACKED = 100 * 1024 * 1024;

const READERS: Record<string, (path: string) => Promise<string>> = {
  '.pdf': readPdf,
  '.docx': readWord,
  '.docm': readWord,
  '.pptx': readPowerPoint,
  '.pptm': readPowerPoint,
  '.ppsx': readPowerPoint,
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
    filter: ({ name, originalSize, size }) => {
      if (!wanted.test(name)) return false;
      // A part that is stored as it is comes out in its own size, whatever is stated.
      unpacked += Math.max(originalSize, size);
      if (unpacked > MAX_UNPACKED) throw new TooLargeError('Too large to unpack');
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

/**
 * Where a tag ends, just after its '>', or -1 if it never does. A quoted value may hold a '>'. A quote opens a value
 * only after '=': anywhere else, as in `title=it's`, it is a character like any other.
 */
function tagEnd(text: string, from: number): number {
  const next = />|=\s*(["'])/g;
  next.lastIndex = from;
  for (let found = next.exec(text); found; found = next.exec(text)) {
    if (found[1] === undefined) return next.lastIndex;
    const close = text.indexOf(found[1], next.lastIndex);
    if (close < 0) return -1;
    next.lastIndex = close + 1;
  }
  return -1;
}

const IN_PLACE_OF: Record<string, string> = { tab: '\t', ptab: '\t', br: '\n', cr: '\n', noBreakHyphen: '-', softHyphen: '\u00ad' };

/** What is shown in a part of a Word or PowerPoint file. Both keep it in `t` elements, in paragraphs called `p`. */
function textOfXml(xml: string): string {
  const element = /<(\/?)(?:[\w.-]+:)?([\w.-]+)/y;
  let text = '';
  let shown = false;
  let fallback = 0; // a second copy of a text box, for old versions of Office
  let at = 0;
  const upTo = (place: number) => {
    if (place < 0) throw new Error('Part of the file is damaged');
    return place;
  };
  const show = (characters: string) => {
    if (shown && fallback === 0) text += characters;
  };
  for (let open = xml.indexOf('<'); open >= 0; open = xml.indexOf('<', at)) {
    show(decodeEntities(xml.slice(at, open)));
    if (xml.startsWith('<!--', open)) {
      at = upTo(xml.indexOf('-->', open + 4)) + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', open)) {
      const end = upTo(xml.indexOf(']]>', open));
      show(xml.slice(open + 9, end));
      at = end + 3;
      continue;
    }
    at = upTo(tagEnd(xml, open));
    element.lastIndex = open;
    const [, close, name] = element.exec(xml) ?? [];
    if (name === undefined) continue; // <?xml … ?>
    const empty = xml[at - 2] === '/';
    if (name === 'Fallback') {
      if (!empty) fallback += close ? -1 : 1;
    } else if (fallback > 0) {
      continue;
    } else if (name === 't') {
      shown = !close && !empty;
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

/** Tags that can stand inside a word. Every other one keeps words apart. */
const INSIDE_WORDS =
  /^(a|abbr|b|big|bdi|bdo|cite|code|del|dfn|em|font|i|ins|kbd|mark|q|s|samp|small|span|strike|strong|sub|sup|tt|u|var|wbr)$/i;

async function readHtml(path: string): Promise<string> {
  return decodeEntities(textOfHtml(decode(await readFile(path))));
}

/** Without tags, comments, scripts and styles. However badly a page is made, each part of it is looked at only a few times. */
function textOfHtml(html: string): string {
  const tag = /<(?:(\/?)([a-z][\w:-]*)|[!?])/iy;
  let text = '';
  let at = 0;
  let quotesFail = false; // a quoted value was never closed, so from there on a tag ends at the first '>'
  for (let open = html.indexOf('<'); open >= 0; open = html.indexOf('<', at)) {
    text += html.slice(at, open);
    if (html.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open + 2); // `<!-->` is a whole comment
      if (end < 0) return text;
      at = end + 3;
      continue;
    }
    tag.lastIndex = open;
    const found = tag.exec(html);
    if (!found) {
      text += '<'; // as in "a < b"
      at = open + 1;
      continue;
    }
    let end = quotesFail ? -1 : tagEnd(html, tag.lastIndex);
    if (end < 0) {
      quotesFail = true;
      end = html.indexOf('>', tag.lastIndex) + 1;
      if (end === 0) return text + html.slice(open); // no more tags at all
    }
    at = end;
    const [, close, name = ''] = found;
    if (!INSIDE_WORDS.test(name)) text += '\n';
    if (!close && /^(script|style)$/i.test(name)) {
      const closing = new RegExp(`</${name}`, 'gi');
      closing.lastIndex = at;
      if (!closing.test(html)) return text;
      at = html.indexOf('>', closing.lastIndex) + 1;
      if (at === 0) return text;
    }
  }
  return text + html.slice(at);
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
