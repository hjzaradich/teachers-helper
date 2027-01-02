import { describe, expect, it } from 'vitest';
import { chartImage } from '../../../shared/conference/chart';
import { sheetDocument, type PrintedSheet } from './document';

const student = { id: 's1', code: 'S-01', name: 'Ana <Ruiz>', preferredName: '', practice: false };
const trend = [
  { assignmentId: 'Enzyme lab', title: 'Enzyme lab', day: '2026-12-01', percent: 81.3 },
  { assignmentId: 'Cell model', title: 'Cell model', day: '2027-01-05', percent: 90 },
];
const missing = [{ assignmentId: 'Osmosis lab', title: 'Osmosis lab', day: '2026-12-11' }];
const sheet = (over: Partial<PrintedSheet> = {}, content: Partial<PrintedSheet['content']> = {}): PrintedSheet => ({
  student,
  classNames: ['Period 1'],
  available: { trend, missing },
  thumbs: [],
  ...over,
  content: {
    strengths: [{ text: 'Asks <why>', sources: ['Praise note, Jan 8'] }],
    trend,
    missing,
    sampleIds: [],
    goal: { text: 'Use your data', sources: ['Comment on Enzyme lab, Dec 1'] },
    ...content,
  },
});
const print = (...sheets: PrintedSheet[]) => sheetDocument(sheets, '2027-01-08');
const words = (...sheets: PrintedSheet[]) =>
  print(...sheets).body.text.replace(/<style>.*?<\/style>/gs, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

it('has the name, class, date and every part, as text', () => {
  const text = words(sheet());
  for (const part of [
    'Ana &lt;Ruiz&gt;', 'Period 1', 'Friday, January 8, 2027', 'Strengths', 'Asks &lt;why&gt;', 'Grades over time', 'Dec 1',
    'Cell model', 'Missing work', 'Dec 11: Osmosis lab', 'Next goal', 'Use your data', 'Notes',
  ]) {
    expect(text).toContain(part);
  }
});

it('has the same chart as the screen', () => {
  const { src } = chartImage(trend);
  expect(print(sheet()).body.text).toContain(`src="${src}" alt="Grades from 0 to 100 percent: Enzyme lab, Dec 1, 81.3%;`);
});

it('has no code and no sources, and the practice line only for made-up students', () => {
  const text = words(sheet());
  for (const part of ['S-01', 'Praise note', 'Comment on', 'made up']) expect(text).not.toContain(part);
  expect(words(sheet({ student: { ...student, practice: true } }))).toContain('Practice class: these students are made up.');
});

it('leaves out a line without text', () => {
  const text = words(sheet({}, { strengths: [{ text: ' ', sources: [] }], goal: { text: '', sources: [] } }));
  expect(text).not.toContain('Strengths');
  expect(text).not.toContain('Next goal');
});

describe('nothing to show', () => {
  const none = { trend: [], missing: [] };
  it('says so when there is nothing', () => {
    const text = words(sheet({ available: none }, none));
    expect(text).toContain('No final scores yet.');
    expect(text).toMatch(/Missing work None/);
  });

  it('says nothing untrue when she took it all off', () => {
    const text = words(sheet({}, none));
    for (const part of ['No final scores yet.', 'Grades over time', 'None', 'Missing work']) expect(text).not.toContain(part);
  });
});

it('lists the last six missing assignments, and counts the ones before', () => {
  const many = Array.from({ length: 11 }, (_, i) => ({ assignmentId: `Lab ${i + 1}.`, title: `Lab ${i + 1}.`, day: '2026-12-11' }));
  const text = words(sheet({ available: { trend, missing: many } }, { missing: many }));
  expect(text).toContain('Lab 6.');
  expect(text).not.toContain('Lab 5.');
  expect(text).toContain('and 5 earlier');
});

it('prints the caption of a sample also without its picture', () => {
  const { text } = print(
    sheet({ thumbs: [{ title: 'Leaf disks', jpegBase64: 'AAAA' }, { title: 'Gel', jpegBase64: '' }] }),
  ).body;
  expect(text).toContain('src="data:image/jpeg;base64,AAAA"');
  expect(text.match(/<img/g)).toHaveLength(2); // and the chart
  for (const caption of ['Leaf disks', 'Gel']) expect(text).toContain(caption);
});

it('names the file after the student, and has a page for each of several', () => {
  expect(print(sheet()).title).toBe('Ana <Ruiz> - conference sheet');
  const two = print(sheet(), sheet({ student: { ...student, name: 'Bo Lind' } }));
  expect(two.title).toBe('Conference sheets - 2027-01-08');
  expect(two.body.text.match(/<section/g)).toHaveLength(2);
});
