// How large the words and pictures of a conference sheet may be, so that it is always one page. No
// script runs in the print window to measure it, so the height is reckoned here, rather too high.
import { CHART } from '../../../shared/conference/chart';

/** All in points. The first that fits is used, and the last whatever comes. */
const SIZES = [
  { text: 11, picture: 150 },
  { text: 10.5, picture: 130 },
  { text: 10, picture: 115 },
  { text: 9.5, picture: 100 },
  { text: 9, picture: 90 },
  { text: 8.5, picture: 80 },
  { text: 8, picture: 65 },
  { text: 7.5, picture: 55 },
] as const;

/** A long name is smaller, or it would take the room of four lines. */
const NAME = 18;
const LONG_NAME = 13;

/** Of the 9.75 inches of the page, this much is kept back, as the letters of another Mac may be wider. */
const SPARE = 18;
const PAGE = 9.75 * 72 - SPARE;
const WIDTH = 7.3 * 72;
const LINE = 1.3;
const HEADING = 9 + 15 + 2;
/** At least two lines to write on, and their heading. */
const NOTES = HEADING + 2 * 24;
/** So many have room for two lines each. Of more, each has one. */
export const FEW_MISSING = 3;
/** The columns beside each other, and one caption, by the style of the page. */
const MISSING = (WIDTH - 18) / 2.4 - 14;
const CAPTION = 130;

/** Under the chart. Two columns are wider, and are enough for a few. */
export const scoredColumns = (scores: number): number => (scores > 6 ? 3 : 2);

/** How wide a character is, in parts of the size of the letters. */
function width(character: string): number {
  // Chinese, Japanese and Korean, and everything after them, such as emoji.
  if (character.codePointAt(0)! >= 0x1100) return 1.05;
  if (/[MWmw@%]/.test(character)) return 0.92;
  return /[A-Z&#]/.test(character) ? 0.7 : 0.53;
}

/** With a little more than the letters take, because lines do not break where they are full. */
const lineCount = (text: string, size: number, wide: number) =>
  Math.ceil(([...text].reduce((sum, character) => sum + width(character), 0) * size * 1.08) / wide) || 1;

const nameSize = (name: string) => (lineCount(name, NAME, WIDTH) > 1 ? LONG_NAME : NAME);

interface OnPage {
  name: string;
  about: string;
  strengths: string[];
  goal: string;
  listed: string[];
  /** How many points the chart has. */
  trend: number;
  captions: string[];
}

/** Of the whole page, with words and pictures of this size. */
export function height(page: OnPage, { text, picture }: { text: number; picture: number }): number {
  const line = text * LINE;
  const list = (texts: string[], wide: number, most = Infinity) =>
    line * texts.reduce((sum, each) => sum + Math.min(most, lineCount(each, text, wide)), 0);
  const parts = [
    12, // the line about made-up students
    lineCount(page.name, nameSize(page.name), WIDTH) * nameSize(page.name) * 1.2,
    list([page.about], WIDTH),
    page.strengths.length > 0 ? HEADING + list(page.strengths, WIDTH - 14) : 0,
    HEADING + (page.trend > 0 ? CHART.height + Math.ceil(page.trend / scoredColumns(page.trend)) * 8.5 * LINE : line),
    HEADING +
      Math.max(
        list(page.listed, MISSING, page.listed.length > FEW_MISSING ? 1 : 2) + line,
        page.captions.length > 0 ? picture + line * Math.max(...page.captions.map((each) => Math.min(2, lineCount(each, text, CAPTION)))) : 0,
      ),
    page.goal ? HEADING + list([page.goal], WIDTH) : 0,
    NOTES,
  ];
  return parts.reduce((sum, part) => sum + part, 0);
}

export const pageSize = (page: OnPage): { text: number; picture: number; name: number } => ({
  ...(SIZES.find((size) => height(page, size) <= PAGE) ?? SIZES.at(-1)!),
  name: nameSize(page.name),
});
