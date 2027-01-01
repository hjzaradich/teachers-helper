import { describe, expect, it } from 'vitest';
import type { LabContent } from '../../../shared/content-formats';
import type { Lab } from '../../../shared/contract/labs';
import { blankLab } from '../../../shared/lab-record';
import { DRAFT_NOTE } from '../../../shared/labs/words';
import { safetySteps, starterLabs } from '../../content';
import { labMarkdown, unreadableLab } from './markdown';

const DONE = '2027-01-04T12:00:00Z';
const labOf = (content: LabContent, change: Partial<Lab> = {}): Lab => ({
  id: 'l', content, unitId: null, source: 'own', verified: true,
  safety: { sds: DONE, risks: DONE, actions: DONE, 'trial-run': DONE }, runs: [], ...change,
});
const blank = (change: Partial<LabContent> = {}): LabContent => ({ ...blankLab('Pond water'), ...change });
const textOf = (change: Partial<LabContent>) => labMarkdown(labOf(blank(change))).text;
const nameOf = (title: string) => labMarkdown(labOf(blankLab(title))).fileName;
const notes = (teacherNotes: string) => textOf({ teacherNotes }).split('## Teacher notes\n\n')[1]!.trimEnd();

/** The text with its Markdown escapes taken out. */
const read = (markdown: string) => markdown.replace(/\\([!-/:-@[-`{-~])/g, '$1');

describe('the page of a lab', () => {
  it('holds every word of every starter lab', () => {
    const wordsIn = (value: unknown): string[] =>
      typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(wordsIn) : [];
    for (const { lab } of starterLabs) {
      const text = read(labMarkdown(labOf(lab)).text).replace(/\s+/g, ' ');
      const { materials, ...rest } = lab;
      const typed = [...wordsIn(rest), ...materials.flatMap(({ name, note }) => [name, note])];
      for (const each of typed) expect(text).toContain(each.replace(/\s+/g, ' ').trim());
    }
  });

  it('reads well from top to bottom', () => {
    const content = blank({
      topic: 'Ecology',
      drivingQuestion: 'What lives in a pond?',
      summary: 'Students look at pond water.',
      periods: { min: 1, max: 2 },
      costPerGroup: 1.5,
      equipment: [
        { name: 'Microscope', perGroup: 1, note: '' },
        { name: 'First aid kit', perGroup: 0.125, note: 'On the wall.' },
      ],
      materials: [{ name: 'Iodine', amount: 2, unit: 'drop', per: 'group', sds: true, note: 'It stains.' }],
      procedures: {
        full: { intro: 'Look closely.', steps: ['Make a slide.', 'Draw it.'] },
        questionOnly: { intro: 'Plan it.', steps: [] },
        studentDesigned: { intro: '', steps: [] },
      },
      dataTables: [{ title: 'What we saw', columns: ['Kind', 'Count'], rows: [['Algae', ''], ['', '']] }],
      analysisQuestions: [
        { question: '', answer: 'Left over.' },
        { question: 'Why?', answer: 'Because.' },
      ],
      teacherNotes: 'Collect it early.\n\nKeep it cool.',
      hazards: [{ hazard: 'Iodine stains.', precaution: 'Wear gloves.' }],
      prepSteps: [
        { text: 'Label jars.', daysBefore: 0 },
        { text: 'Collect water.', daysBefore: 1 },
      ],
    });
    const run = { id: 'r', labId: 'l', date: '2027-01-14', sections: 3, groupsPerSection: 8, sparePercent: 10 };
    const { text } = labMarkdown(labOf(content, { verified: false, safety: { sds: DONE, risks: null, actions: null, 'trial-run': null }, runs: [run] }));
    expect(text).toBe(`Draft, not yet verified by you.

# Pond water

What lives in a pond?

Students look at pond water.

- Topic: Ecology
- Time: 1 to 2 class periods
- Students per group: 4
- Cost per group: $1.50

## Safety check

The safety check is not complete.

- Review the Safety Data Sheets: done on Monday, January 4, 2027
- Assess the risks: not done yet
- Choose safety actions: not done yet
- Do a trial run: not done yet

## Hazards

- Iodine stains.${'  '}
  What students do: Wear gloves.

## Materials

- Iodine: 2 drops per group${'  '}
  Read its Safety Data Sheet.${'  '}
  It stains.

## Equipment

- Microscope: 1 per group
- First aid kit: 1 for 8 groups${'  '}
  On the wall.

## Prep steps

- 1 day before: Collect water.
- On the day: Label jars.

## Procedures

### Full procedure

Look closely.

1. Make a slide.
2. Draw it.

### Question only

Plan it.

## Data tables

### What we saw

| Kind  | Count |
| ----- | ----- |
| Algae |       |
|       |       |

## Analysis questions

1. Why?${'  '}
   Answer: Because.

An answer that has no question yet: Left over.

## Teacher notes

Collect it early.

Keep it cool.

## Planned dates

- Thursday, January 14, 2027: 3 sections, 8 groups in each, 10% spare
`);
  });

  it('leaves out empty parts with their headings', () => {
    expect(textOf({}).match(/^#+ .*/gm)).toEqual(['# Pond water', '## Safety check']);
    expect(textOf({})).not.toMatch(/Topic|Cost/);
    const empty = { intro: ' ', steps: [' '] };
    const text = textOf({
      procedures: { full: empty, questionOnly: empty, studentDesigned: empty },
      dataTables: [{ title: '', columns: ['', ''], rows: [['', '']] }],
      analysisQuestions: [{ question: '', answer: '' }],
      hazards: [{ hazard: '', precaution: '' }],
      prepSteps: [{ text: '', daysBefore: 2 }],
    });
    expect(text).toBe(textOf({}));
  });

  it('keeps what is half written', () => {
    expect(textOf({ hazards: [{ hazard: '', precaution: 'Wear gloves.' }] })).toContain('- What students do: Wear gloves.\n');
    expect(textOf({ dataTables: [{ title: 'Counts', columns: [], rows: [] }] })).toContain('### Counts\n');
    expect(textOf({ dataTables: [{ title: '', columns: ['Kind'], rows: [] }] })).toContain('| Kind |\n| ---- |\n');
    expect(textOf({ materials: [{ name: '', amount: 3, unit: 'g', per: 'run', sds: false, note: '' }] })).toContain(
      '- No name yet: 3 g for all sections together\n',
    );
    expect(textOf({ equipment: [{ name: ' ', perGroup: 2, note: '' }] })).toContain('- No name yet: 2 per group\n');
  });

  it('begins with the draft note only until she has verified it', () => {
    expect(labMarkdown(labOf(blank(), { verified: false })).text.startsWith(`${DRAFT_NOTE}\n`)).toBe(true);
    expect(labMarkdown(labOf(blank())).text.startsWith('# Pond water\n')).toBe(true);
    expect(textOf({})).not.toContain(DRAFT_NOTE);
  });

  it('says whether the safety check is complete', () => {
    expect(textOf({})).toContain('The safety check is complete.');
    const { text } = labMarkdown(labOf(blank(), { safety: { sds: DONE, risks: DONE, actions: DONE, 'trial-run': null } }));
    expect(text).toContain('The safety check is not complete.');
    for (const { title } of safetySteps) expect(text).toContain(title);
  });
});

describe('what she typed', () => {
  it.each([
    ['# Not a heading', '\\# Not a heading'],
    ['-', '\\-'],
    ['- - -', '\\- - -'],
    ['+ 5 mL', '\\+ 5 mL'],
    ['* see below', '\\* see below'],
    ['1. Not a step', '1\\. Not a step'],
    ['2) Not a step', '2\\) Not a step'],
    ['> 5 g', '\\> 5 g'],
    ['---', '\\---'],
    ['***', '\\***'],
    ['===', '\\==='],
    ['~~~', '\\~\\~\\~'],
    ['--- | ---', '\\--- | ---'],
    ['a *b* c', 'a \\*b\\* c'],
    ['_b_', '\\_b\\_'],
    ['<b>x</b>', '\\<b>x\\</b>'],
    ['[a]: b', '\\[a]: b'],
    ['`x`', '\\`x\\`'],
    ['&amp;', '\\&amp;'],
    ['a\\*b', 'a\\\\\\*b'],
    ['~~gone~~', '~~gone\\~\\~'],
  ])('%s does not turn into markup', (typed, written) => {
    expect(notes(typed)).toBe(written);
    expect(notes(`first\n${typed}`)).toBe(`first  \n${written}`);
  });

  it.each(['2 * 3 = 6', 'snake_case', 'Name: ____', 'pH < 7 and > 2', '~5 mL to ~10 mL', 'salt & water', '1.5 g', '-5 °C', '#3', 'H+'])(
    '%s is left as it is',
    (typed) => expect(notes(typed)).toBe(typed),
  );

  it('keeps its lines and paragraphs', () => {
    expect(notes('one\r\ntwo\n\n\nthree')).toBe('one  \ntwo\n\nthree');
  });

  it.each([
    ['a list under a line', 'Tips\n- Cold.\n- Dry.', 'Tips\n- Cold.\n- Dry.'],
    ['a list in a list', '- a\n  - b\n      - c\n  - d\n- e', '- a\n  - b\n    - c\n  - d\n- e'],
    ['one space or a tab further in', '- a\n - b\n\t- c', '- a\n  - b\n    - c'],
    ['a line after the list, which is not in it', '- a\n  - b\nAfter.', '- a\n  - b\n\nAfter.'],
    ['a line of an item', '- a\n  more\n- b', '- a  \n  more\n- b'],
    ['a line of the outer item', '- a\n  - b\n  more', '- a\n  - b\n\n  more'],
    ['empty lines', '- a\n\n  more\n\n\n- b\n\nAfter.', '- a\n\n  more\n\n- b\n\nAfter.'],
    ['what an item holds', '- # a\n- - b\n- 1. c\n- *d*\n  > e', '- \\# a\n- \\- b\n- 1\\. c\n- \\*d\\*  \n  \\> e'],
    ['a line that is further in, without a list', 'a\n      b', 'a  \nb'],
  ])('keeps her lists: %s', (_, typed, written) => expect(notes(typed)).toBe(written));

  it('does not run a list of hers into the one after it', () => {
    expect(textOf({ summary: 'First:\n- Look' })).toContain('First:\n- Look\n\n<!-- -->\n\n- Time: ');
  });

  it('stays inside its list item', () => {
    const procedures = blank().procedures;
    const steps = [...Array.from({ length: 9 }, () => 'Stir.'), 'Wait.\n- Stir.\n\nPour.'];
    expect(textOf({ procedures: { ...procedures, full: { intro: '', steps } } })).toContain(
      '10. Wait.\n    - Stir.\n\n    Pour.\n',
    );
  });

  it('stays inside its table cell', () => {
    const text = textOf({ dataTables: [{ title: 'T', columns: ['a|b', 'c'], rows: [['x\ny', '\\|'], ['', '']] }] });
    expect(text).toContain('| a\\|b     | c    |\n');
    expect(text).toContain('| x <br> y | \\\\\\| |\n');
  });

  it('stays on one line in a heading, with the # at its end', () => {
    const text = labMarkdown(labOf(blankLab('Lab\n- # #'))).text;
    expect(text.split('\n')[0]).toBe('# Lab - # \\#');
  });
});

describe('the file name', () => {
  it.each([
    ['Enzyme lab', 'Enzyme lab.md'],
    ['A/B: "test"', 'A B test.md'],
    ['a\\b*c?d<e>f|g\u0007h', 'a b c d e f g h.md'],
    ['..hidden. .', 'hidden.md'],
    ['///', 'Lab.md'],
    ['CON', 'Lab CON.md'],
    ['com1.results', 'Lab com1.results.md'],
    ['Contest', 'Contest.md'],
    ['Broken \ud83d half', 'Broken half.md'],
  ])('%j becomes %s', (title, name) => expect(nameOf(title)).toBe(name));

  it('is short enough, and not cut inside an accent or emoji', () => {
    for (const letter of ['e\u0301', '👩🏽‍🔬', '水']) {
      const name = nameOf(letter.repeat(200));
      expect(Buffer.byteLength(name)).toBeLessThanOrEqual(103);
      expect(Buffer.byteLength(name)).toBeGreaterThan(85);
      expect(name.slice(0, -3).replaceAll(letter, '')).toBe('');
    }
    expect(nameOf(`${'a'.repeat(99)}. b`)).toBe(`${'a'.repeat(99)}.md`);
    expect(nameOf('a'.repeat(101))).toBe(`${'a'.repeat(100)}.md`);
  });
});

it('gives a lab that cannot be read a page with its text as it is', () => {
  const { fileName, text } = unreadableLab('A/B *test*', '{"title": "```"\n broken');
  expect(fileName).toBe('A B test.md');
  expect(text).toBe(`This lab could not be read, so this page holds its text as it is stored.

# A/B \\*test\\*

\`\`\`\`
{"title": "\`\`\`"
 broken
\`\`\`\`
`);
});
