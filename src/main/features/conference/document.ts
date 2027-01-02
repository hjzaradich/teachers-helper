// Conference sheets on paper: one page for each student, however much is on it.
import type { ConferenceSheet } from '../../../shared/contract/conference';
import { CHART, gradeChart } from '../../../shared/conference/chart';
import { MISSING_LISTED, shortDay, type SheetContent } from '../../../shared/conference/draft';
import { longDate } from '../../../shared/labs/words';
import type { StudentRef } from '../../../shared/people/types';
import { html, lines, type SafeHtml } from '../../printing/html';
import type { PrintDoc } from '../../printing/printer';
import { FEW_MISSING, pageSize } from './page-size';

/** So few have their titles in two columns, which are wider. */
const FEW_SCORES = 6;
/** A name of a class is hers, and can be long. */
const CLASSES_NAMED = 4;
const CLASS_LENGTH = 40;
/** More lines than fit. The page ends where it ends. */
const NOTE_LINES = 20;

export interface PrintedSheet {
  student: StudentRef;
  classNames: string[];
  content: SheetContent;
  available: ConferenceSheet['available'];
  /** `jpegBase64` is empty for a picture that could not be read. */
  thumbs: { title: string; jpegBase64: string }[];
}

// The page is as high as the paper lets it be, and no higher. What is left over is for notes.
const STYLE = html`<style>
@page sheet { @bottom-center { content: none; } }
.sheet { page: sheet; display: flex; flex-direction: column; height: 9.75in; overflow: hidden; break-inside: avoid; line-height: 1.3; }
.sheet + .sheet { break-before: page; }
.sheet > * { flex: none; }
.sheet h1, .sheet p, .sheet ul { margin: 0; }
.sheet h2 { margin: 9pt 0 2pt; font-size: 12pt; }
.sheet ul { padding-left: 14pt; }
.sheet .made-up { font-size: 9pt; }
.sheet svg { display: block; width: ${CHART.width}pt; height: ${CHART.height}pt; }
.sheet .scored { column-gap: 12pt; padding: 0; list-style: none; font-size: 8.5pt; }
.sheet .scored li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* These would let a line break where it must not. */
.sheet :is(.scored, .line-only) wbr { display: none; }
.sheet .beside { display: flex; gap: 18pt; }
.sheet .beside > * { min-width: 0; }
.sheet .beside > :first-child { flex: 1 1 0; }
.sheet .beside > :last-child { flex: 1.4 1 0; }
.sheet .short { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.sheet .line-only { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sheet .samples { display: flex; gap: 14pt; }
.sheet .samples > div { flex: 1 1 0; max-width: 160pt; }
.sheet .samples img { display: block; max-width: 100%; border: 0.5pt solid #000; }
.sheet .notes { flex: 1 1 0; display: flex; flex-direction: column; overflow: hidden; }
.sheet .notes h2 { flex: none; }
.sheet .lines { flex: 1 1 0; min-height: 0; margin: 0; overflow: hidden; }
</style>`;

/** `date` is the day on the page, as YYYY-MM-DD. */
export function sheetDocument(sheets: PrintedSheet[], date: string): PrintDoc {
  const [only, ...others] = sheets;
  return {
    title: only && others.length === 0 ? `${only.student.name} - conference sheet` : `Conference sheets - ${date}`,
    body: html`${STYLE}${sheets.map((sheet) => page(sheet, date))}`,
  };
}

function page(sheet: PrintedSheet, date: string): SafeHtml {
  const { student, classNames, content, available, thumbs } = sheet;
  const { trend, missing } = content;
  const strengths = content.strengths.map(({ text }) => text.trim()).filter(Boolean);
  const goal = content.goal?.text.trim() ?? '';
  const classes = classNames.slice(0, CLASSES_NAMED).map((name) => (name.length > CLASS_LENGTH ? `${name.slice(0, CLASS_LENGTH)}…` : name));
  const about = ['Conference sheet', ...classes, longDate(date)].join(' · ');
  const listed = missing.slice(-MISSING_LISTED).map(({ title, day }) => `${shortDay(day)}: ${title}`);
  // What she took off is left out without a word: that there is none would not be true.
  const grades = trend.length > 0 ? chart(trend) : available.trend.length > 0 ? null : html`<p>No final scores yet.</p>`;
  const showsMissing = missing.length > 0 || available.missing.length === 0;
  const size = pageSize({
    name: student.name, about, strengths, goal, listed, trend: trend.length, captions: thumbs.map(({ title }) => title),
  });

  return html`<section class="sheet" style="font-size: ${size.text}pt">
    ${student.practice ? html`<p class="made-up">Practice class: these students are made up.</p>` : null}
    <h1 style="font-size: ${size.name}pt">${student.name}</h1>
    <p>${about}</p>
    ${strengths.length > 0 ? html`<h2>Strengths</h2><ul>${strengths.map((text) => html`<li>${text}</li>`)}</ul>` : null}
    ${grades && html`<h2>Grades over time</h2>${grades}`}
    <div class="beside">
      ${showsMissing ? html`<div><h2>Missing work</h2>${missingWork(listed, missing.length)}</div>` : null}
      ${thumbs.length > 0 ? html`<div><h2>Work samples</h2><div class="samples">${thumbs.map((thumb) => sample(thumb, size.picture))}</div></div>` : null}
    </div>
    ${goal ? html`<h2>Next goal</h2><p>${goal}</p>` : null}
    <div class="notes"><h2>Notes</h2>${lines(NOTE_LINES)}</div>
  </section>`;
}

function missingWork(listed: string[], count: number): SafeHtml {
  if (count === 0) return html`<p>None</p>`;
  const earlier = count - listed.length;
  return html`<ul>${listed.map((text) => html`<li><span class="${count > FEW_MISSING ? 'line-only' : 'short'}">${text}</span></li>`)}</ul>${
    earlier > 0 ? html`<p>and ${earlier} earlier</p>` : null
  }`;
}

const sample = ({ title, jpegBase64 }: PrintedSheet['thumbs'][number], height: number): SafeHtml => html`<div>
  ${jpegBase64 ? html`<img alt="" style="max-height: ${height}pt" src="data:image/jpeg;base64,${jpegBase64}">` : null}
  <p class="short">${title}</p>
</div>`;

/** The same as TrendChart on the screen. Under it, what each point is. */
function chart(trend: SheetContent['trend']): SafeHtml {
  const { label, grid, line, points } = gradeChart(trend);
  return html`<svg viewBox="0 0 ${CHART.width} ${CHART.height}" role="img" aria-label="${label}" font-size="${CHART.text}">
    ${grid.map(
      ({ y, text }) => html`<line x1="${CHART.left}" x2="${CHART.right}" y1="${y}" y2="${y}" stroke="#000" stroke-width="0.4" />
        <text x="${CHART.left - 5}" y="${y + 3}" text-anchor="end">${text}</text>`,
    )}
    <polyline points="${line}" fill="none" stroke="#000" stroke-width="1.5" />
    ${points.map(
      ({ x, y, text, textY, day }) => html`<circle cx="${x}" cy="${y}" r="2.8" />
        <text x="${x}" y="${textY}" text-anchor="middle" font-weight="600">${text}</text>
        <text x="${x}" y="${CHART.height - 5}" text-anchor="middle">${day}</text>`,
    )}
  </svg>
  <ul class="scored" style="columns: ${trend.length > FEW_SCORES ? 3 : 2}">${trend.map(({ title, day }) => html`<li>${shortDay(day)}: ${title}</li>`)}</ul>`;
}
