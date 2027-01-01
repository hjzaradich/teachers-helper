import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { SlideDeck } from '../../../shared/draft-formats';
import { SLIDE_BASE } from './base';

type Slide = SlideDeck['slides'][number];
type Table = Slide['tables'][number];

const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OFFICE = 'http://schemas.openxmlformats.org';
const RELATION = `${OFFICE}/officeDocument/2006/relationships`;
const NAMESPACES = `xmlns:a="${OFFICE}/drawingml/2006/main" xmlns:r="${RELATION}" xmlns:p="${OFFICE}/presentationml/2006/main"`;
const PART_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml';
/** PowerPoint's own style for a new table. It follows the colors of the design. */
const TABLE_STYLE = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';

// Places on the slide, in points, 72 to an inch. They repeat what scripts/make-slide-base.py puts in the base file.
const SLIDE_HEIGHT = 540;
const LEFT = 48;
const WIDTH = 864;
const UNDER_TITLE = 112;
const TITLE = { width: WIDTH, height: 90 };
const BODY = { top: 126, width: WIDTH, height: 356 };
const FIRST_TITLE = { width: 816, height: 115 };
const FIRST_BODY = { width: 672, height: 138 };
const LOWEST_TABLE = 468;
const GAP = 12;
/** The empty edge inside a text box or a cell, both sides together. */
const EDGE = { x: 14.4, y: 7.2 };
const BULLET_INDENT = 27;
const EMU_PER_POINT = 12700;

// Sizes to try, in points. The first of a title or of bullets is the one the design has.
const TITLE_SIZES = [36, 32, 28, 24];
const FIRST_TITLE_SIZES = [44, 36, 32, 28];
const BULLET_SIZES = [28, 24, 20, 18];
const TABLE_SIZES = [20, 16, 14];
const MANY_ROWS = 5;

/** The lines of a text, without the characters that XML does not allow. */
const splitLines = (text: string) =>
  text
    .split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/)
    .map((line) => line.replace(/[^\P{Cc}\t]|[\p{Cs}\ufffe\uffff]/gu, ''));

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One paragraph. Line breaks stay inside it, so that they do not become bullets of their own. */
function paragraph(text: string, size?: number): string {
  const look = `lang="en-US"${size ? ` sz="${size * 100}"` : ''}`;
  const runs = splitLines(text).map((line) => line && `<a:r><a:rPr ${look}/><a:t>${escapeXml(line)}</a:t></a:r>`);
  return `<a:p>${runs.join(`<a:br><a:rPr ${look}/></a:br>`) || `<a:endParaRPr ${look}/>`}</a:p>`;
}

/** How wide the characters from space to ~ are in Calibri, the font of the design, in hundredths of the size. */
const WIDTHS = [
  23, 33, 40, 50, 51, 71, 68, 22, 30, 30, 50, 50, 25, 31, 25, 39, 51, 51, 51, 51, 51, 51, 51, 51, 51, 51, 27, 27,
  50, 50, 50, 46, 89, 58, 54, 53, 62, 49, 46, 63, 62, 25, 32, 52, 42, 85, 65, 66, 52, 67, 54, 46, 49, 64, 57, 89,
  52, 49, 47, 31, 39, 31, 50, 50, 29, 48, 53, 42, 53, 50, 31, 47, 53, 23, 24, 45, 23, 80, 53, 53, 53, 53, 35, 39,
  33, 53, 45, 71, 43, 45, 40, 31, 46, 31, 50,
];
/** For any other character: as wide as a wide letter. */
const OTHER_WIDTH = 65;
/** Emoji, and the scripts of East Asia, which start at this code point. */
const WIDE_FROM = 0x2e80;
const WIDE_WIDTH = 125;
/** Bold text is a little wider, and programs do not all measure alike. */
const SPARE = 1.05;

function textWidth(text: string, size: number): number {
  let hundredths = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    hundredths += WIDTHS[code - 32] ?? (code >= WIDE_FROM ? WIDE_WIDTH : OTHER_WIDTH);
  }
  return (hundredths / 100) * size * SPARE;
}

/** How many lines the text takes. An estimate, because she may have another font. */
function countLines(text: string, size: number, width: number): number {
  const space = textWidth(' ', size);
  let lines = 0;
  for (const line of splitLines(text)) {
    lines += 1;
    let used = 0;
    for (const word of line.split(' ')) {
      const needed = textWidth(word, size);
      if (used > 0 && used + needed > width) {
        lines += 1;
        used = 0;
      }
      used += needed;
      // A word longer than a line is broken.
      for (; used > width; used -= width) lines += 1;
      used += space;
    }
  }
  return lines;
}

const textHeight = (lines: number, size: number) => lines * size * 1.22;

function titleHeight(title: string, size: number, width: number): number {
  return textHeight(countLines(title, size, width - EDGE.x), size) + EDGE.y;
}

function bulletsHeight(bullets: string[], size: number, width: number): number {
  const lines = bullets.reduce((sum, bullet) => sum + countLines(bullet, size, width - EDGE.x - BULLET_INDENT), 0);
  const between = bullets.length * size * 0.2;
  return textHeight(lines, size) + between + EDGE.y;
}

function rowHeights(table: Table, size: number): number[] {
  const width = WIDTH / table.columns.length - EDGE.x;
  return [table.columns, ...table.rows].map(
    (row) => textHeight(Math.max(...row.map((cell) => countLines(cell, size, width))), size) + EDGE.y,
  );
}

const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0);

/** The first that fits, or else the last: a full slide runs off the bottom before it gets too small to read. */
const firstThatFits = <T>(choices: T[], fits: (choice: T) => boolean) => choices.find(fits) ?? choices[choices.length - 1];

const emu = (points: number) => Math.round(points * EMU_PER_POINT);

/** Where something is and how big it is. `tag` is the element, which differs for tables. */
const place = (tag: string, top: number, height: number) =>
  `<${tag}><a:off x="${emu(LEFT)}" y="${emu(top)}"/><a:ext cx="${emu(WIDTH)}" cy="${emu(height)}"/></${tag}>`;

/** Text in one of the layout's own places, so that a change of design reaches it. */
const placeholder = (id: number, name: string, holder: string, paragraphs: string, where = '') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>` +
  `<p:nvPr><p:ph ${holder}/></p:nvPr></p:nvSpPr><p:spPr>${where}</p:spPr>` +
  `<p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;

function tableFrame(id: number, table: Table, size: number, top: number): string {
  const heights = rowHeights(table, size);
  const cell = (text: string) =>
    `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${paragraph(text, size)}</a:txBody><a:tcPr/></a:tc>`;
  const rows = [table.columns, ...table.rows].map(
    (row, i) => `<a:tr h="${emu(heights[i])}">${row.map(cell).join('')}</a:tr>`,
  );
  const column = `<a:gridCol w="${Math.floor(emu(WIDTH) / table.columns.length)}"/>`;
  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table"/>` +
    `<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    place('p:xfrm', top, sum(heights)) +
    `<a:graphic><a:graphicData uri="${OFFICE}/drawingml/2006/table"><a:tbl>` +
    `<a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>${TABLE_STYLE}</a:tableStyleId></a:tblPr>` +
    `<a:tblGrid>${column.repeat(table.columns.length)}</a:tblGrid>${rows.join('')}` +
    `</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
  );
}

/** What is on a slide, and the number of the layout it uses. */
function slideContent(slide: Slide): { layout: number; shapes: string } {
  const [table] = slide.tables;
  const { bullets } = slide;
  // The title layout has little room under the title. With a table or much text, a title slide looks like the others.
  const first =
    slide.kind === 'title' &&
    !table &&
    BULLET_SIZES.some((size) => bulletsHeight(bullets, size, FIRST_BODY.width) <= FIRST_BODY.height);

  const titleSizes = first ? FIRST_TITLE_SIZES : TITLE_SIZES;
  const titleBox = first ? FIRST_TITLE : TITLE;
  const titleSize = firstThatFits(
    titleSizes,
    (size) => titleHeight(slide.title, size, titleBox.width) <= titleBox.height,
  );
  // Programs shrink a text only when somebody edits it, so the size is set here. A text that fits at the size of
  // the design carries none, and follows when she changes the design.
  const sized = (texts: string[], size: number, designSize: number) =>
    texts.map((text) => paragraph(text, size < designSize ? size : undefined)).join('');

  let shapes = placeholder(
    2,
    'Title',
    first ? 'type="ctrTitle"' : 'type="title"',
    sized([slide.title], titleSize, titleSizes[0]),
  );
  const addBullets = (holder: string, size: number, where?: string) => {
    shapes += placeholder(3, 'Text', holder, sized(bullets, size, BULLET_SIZES[0]), where);
  };

  if (table) {
    // Bullets and a table need the room, so they start right under the title.
    const top = bullets.length > 0 ? UNDER_TITLE : BODY.top;
    const room = SLIDE_HEIGHT - top - GAP;
    const above = (size: number) => (bullets.length > 0 ? bulletsHeight(bullets, size, WIDTH) + GAP : 0);
    const tableSizes = table.rows.length > MANY_ROWS ? TABLE_SIZES.slice(1) : TABLE_SIZES;
    const choices = tableSizes.flatMap((cells) =>
      // Bullets smaller than the table under them would look like a mistake.
      BULLET_SIZES.filter((text) => text >= cells).map((text) => ({ cells, text })),
    );
    const size = firstThatFits(choices, ({ cells, text }) => above(text) + sum(rowHeights(table, cells)) <= room);
    if (bullets.length > 0) {
      addBullets('idx="1"', size.text, place('a:xfrm', top, bulletsHeight(bullets, size.text, WIDTH)));
    }
    // Under far too much text the table would start below the slide, and she would not know that there is one.
    shapes += tableFrame(4, table, size.cells, Math.min(top + above(size.text), LOWEST_TABLE));
  } else if (bullets.length > 0) {
    const bodyBox = first ? FIRST_BODY : BODY;
    addBullets(
      first ? 'type="subTitle" idx="1"' : 'idx="1"',
      firstThatFits(BULLET_SIZES, (size) => bulletsHeight(bullets, size, bodyBox.width) <= bodyBox.height),
    );
  }
  return { layout: first ? 1 : bullets.length > 0 ? 2 : 6, shapes };
}

/** What only the teacher sees. */
function notesShapes(slide: Slide): string {
  const notes = [
    slide.answer && `Answer: ${slide.answer}`,
    slide.notes,
    slide.pictureIdea && `Picture idea: ${slide.pictureIdea}`,
  ];
  const lines = splitLines(notes.filter((part) => part).join('\n\n'));
  return (
    '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/>' +
    '<p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr>' +
    '<p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>' +
    placeholder(3, 'Notes', 'type="body" idx="1"', lines.map((line) => paragraph(line)).join(''))
  );
}

/** A slide or a page of notes. `kind` is the element. */
const page = (kind: 'sld' | 'notes', shapes: string) =>
  `${DECLARATION}<p:${kind} ${NAMESPACES}><p:cSld><p:spTree>` +
  `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}` +
  `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:${kind}>`;

const relation = (id: string, type: string, target: string) =>
  `<Relationship Id="${id}" Type="${RELATION}/${type}" Target="${target}"/>`;

const relations = (...list: string[]) =>
  `${DECLARATION}<Relationships xmlns="${OFFICE}/package/2006/relationships">${list.join('')}</Relationships>`;

const contentType = (part: string, type: string) =>
  `<Override PartName="/${part}" ContentType="${PART_TYPE}.${type}+xml"/>`;

/** The deck as a PowerPoint file. Answers and picture ideas are in the speaker notes only. */
export function buildSlides(deck: SlideDeck): Uint8Array {
  const files = unzipSync(Buffer.from(SLIDE_BASE, 'base64'));
  const add = (path: string, text: string) => {
    files[path] = strToU8(text);
  };
  const putBefore = (path: string, mark: string, text: string) => {
    const [before, after, ...more] = strFromU8(files[path]).split(mark);
    if (after === undefined || more.length > 0) throw new Error(`The slide base has changed: ${path}`);
    add(path, before + text + mark + after);
  };

  const types: string[] = [];
  const ids: string[] = [];
  const links: string[] = [];
  deck.slides.forEach((slide, i) => {
    const n = i + 1;
    const { layout, shapes } = slideContent(slide);
    add(`ppt/slides/slide${n}.xml`, page('sld', shapes));
    add(
      `ppt/slides/_rels/slide${n}.xml.rels`,
      relations(
        relation('rId1', 'slideLayout', `../slideLayouts/slideLayout${layout}.xml`),
        relation('rId2', 'notesSlide', `../notesSlides/notesSlide${n}.xml`),
      ),
    );
    add(`ppt/notesSlides/notesSlide${n}.xml`, page('notes', notesShapes(slide)));
    add(
      `ppt/notesSlides/_rels/notesSlide${n}.xml.rels`,
      relations(
        relation('rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'),
        relation('rId2', 'slide', `../slides/slide${n}.xml`),
      ),
    );
    types.push(contentType(`ppt/slides/slide${n}.xml`, 'slide'));
    types.push(contentType(`ppt/notesSlides/notesSlide${n}.xml`, 'notesSlide'));
    // The format wants slide ids of 256 and up.
    ids.push(`<p:sldId id="${256 + i}" r:id="rIdSlide${n}"/>`);
    links.push(relation(`rIdSlide${n}`, 'slide', `slides/slide${n}.xml`));
  });
  putBefore('[Content_Types].xml', '</Types>', types.join(''));
  putBefore('ppt/_rels/presentation.xml.rels', '</Relationships>', links.join(''));
  putBefore('ppt/presentation.xml', '</p:sldIdLst>', ids.join(''));
  putBefore('docProps/core.xml', '</dc:title>', escapeXml(splitLines(deck.title).join(' ')));

  // One date for every file, because a Mac with a clock before 1980 could not make a zip at all.
  return zipSync(files, { mtime: new Date(1980, 0, 1) });
}
