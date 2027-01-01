/*
 * How to write a printed page. Each block comes with the shared print style:
 *
 *   html`<p class="notice">Wear goggles.</p>`                a line in a frame, for the top of the page
 *   html`<ol class="steps"><li>${step}</li></ol>`            numbered steps, with space between them
 *   html`<ul class="ticks"><li>${task}</li></ul>`            a list with a box to tick before each item
 *   html`<td><span class="tick"></span></td>`                a box to tick anywhere else
 *   html`<table class="fill">...</table>`                    a table whose cells are tall enough to write in
 *   lines(3)                                                 lines to write on
 *   html`<div class="draw"></div>`                           an empty frame to draw in
 *
 * Plain h1 to h3, p, ul, ol and table need no class. Put rows of headings in <thead>: they are then
 * repeated on every page. `sample.ts` uses every block.
 *
 * Values go in text or in a quoted attribute, never in a tag name, in CSS or in an address.
 */

// Not exported as a class, so that markup can only come from this file.
class SafeHtml {
  // Makes the type refuse any other object that has a `text`.
  private readonly safe = true;
  constructor(readonly text: string) {}
}
export type { SafeHtml };

type Value = string | number | null | SafeHtml | SafeHtml[];

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function toMarkup(value: Value): string {
  if (Array.isArray(value)) return value.map(toMarkup).join('');
  if (value instanceof SafeHtml) return value.text;
  return value === null ? '' : String(value).replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

/** Markup with values in it. Everything that is not markup of its own is escaped, and null is empty. */
export function html(parts: TemplateStringsArray, ...values: Value[]): SafeHtml {
  return new SafeHtml(parts.reduce((text, part, i) => text + toMarkup(values[i - 1]) + part));
}

// A tag, or a run of 30 characters or more without a space. An escaped character counts as one.
const TAG_OR_LONG_RUN = /<[^>]*>|(?:&[^;\s]*;|[^\s<&]){30,}/gu;

/**
 * Lets a web address or other very long run break anywhere, which would otherwise push a table off
 * the paper. Done here and not with CSS, which would then break ordinary words in narrow columns too.
 */
export const breakLongRuns = (markup: SafeHtml): SafeHtml =>
  new SafeHtml(
    toMarkup(markup).replace(TAG_OR_LONG_RUN, (found) =>
      found.startsWith('<') ? found : found.replace(/(?:&[^;]*;|[^&]){10}(?!\p{M})/gu, '$&<wbr>'),
    ),
  );

/** Empty lines to write on. */
export const lines = (count: number): SafeHtml =>
  html`<div class="lines">${Array.from({ length: count }, () => html`<div class="line"></div>`)}</div>`;

/** The one print style. The size and margins are set here, so that paper and PDF come out the same. */
export const styles = (landscape: boolean): SafeHtml =>
  new SafeHtml(`<style>
@page {
  size: ${landscape ? '11in 8.5in' : '8.5in 11in'};
  margin: 0.6in;
  @bottom-center {
    content: 'Page ' counter(page) ' of ' counter(pages);
    font: 9pt system-ui, sans-serif;
  }
}
*, ::before { box-sizing: border-box; }
body { margin: 0; color: #000; background: #fff; font: 11pt/1.4 system-ui, sans-serif; overflow-wrap: break-word; }
h1, h2, h3 { margin: 14pt 0 4pt; line-height: 1.2; break-after: avoid; break-inside: avoid; }
h1 { margin-top: 0; font-size: 18pt; }
h2 { font-size: 13pt; }
h3 { font-size: 11pt; }
p, ul, ol, table { margin: 0 0 8pt; }
p { orphans: 2; widows: 2; }
ul, ol { padding-left: 20pt; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 0.75pt solid #000; padding: 3pt 5pt; text-align: left; vertical-align: top; }
tr, img { break-inside: avoid; }
img { max-width: 100%; }
.notice { border: 1.5pt solid #000; padding: 5pt 8pt; font-weight: 600; break-inside: avoid; }
.steps > li { margin-bottom: 7pt; padding-left: 3pt; break-inside: avoid; }
.ticks { padding-left: 0; list-style: none; }
.ticks > li { position: relative; margin-bottom: 6pt; padding-left: 20pt; break-inside: avoid; }
.tick, .ticks > li::before { display: inline-block; width: 11pt; height: 11pt; border: 1pt solid #000; }
.ticks > li::before { position: absolute; top: 2pt; left: 0; content: ''; }
.tick { vertical-align: -1.5pt; }
.fill { table-layout: fixed; }
.fill td { height: 0.4in; }
.line { height: 0.33in; border-bottom: 0.75pt solid #000; break-inside: avoid; }
.lines { margin-bottom: 10pt; }
.draw { height: 2.5in; margin-bottom: 8pt; border: 0.75pt solid #000; break-inside: avoid; }
</style>`);
