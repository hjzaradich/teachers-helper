import { describe, expect, it } from 'vitest';
import type { LessonOutline, QuestionSet } from '../../../shared/draft-formats';
import { SEGMENT_KINDS } from '../../../shared/draft-formats';
import { SEGMENT_WORDS, startTimes } from '../../../shared/plans/words';
import { sampleAnswer } from '../../handoff/samples';
import { outlineDoc, outlineMarkdown, questionsDoc, questionsMarkdown } from './documents';

function output<T>(name: string): T {
  const [job] = sampleAnswer(name)!.jobs;
  if (job.status !== 'done') throw new Error(`${name} failed`);
  return job.output as T;
}
const outline = output<LessonOutline>('lesson-outline');
const set = output<QuestionSet>('question-set');

type Segment = LessonOutline['days'][number]['segments'][number];
const segment = (change: Partial<Segment> = {}): Segment => ({
  minutes: 5,
  kind: 'teach',
  title: 'Talk',
  teacherDoes: 'Talks.',
  studentsDo: 'Listen.',
  uses: [],
  checkIns: [],
  ...change,
});
const outlineOf = (change: Partial<LessonOutline> = {}, segments = [segment()]): LessonOutline => ({
  title: 'Cells',
  topic: 'Cells',
  summary: 'A short lesson.',
  objectives: ['Explain it.'],
  days: [{ title: 'First', segments }],
  ...change,
});

const secrets = (): QuestionSet => ({
  title: 'Quiz',
  hooks: [{ question: 'Why wilt?', howToUse: 'HOWTO', listenFor: 'LISTEN' }],
  checkIns: [
    { question: 'Which one?', choices: ['Salt', 'Water'], answer: 'Water', explanation: 'EXPLAIN' },
    { question: 'Say why.', choices: [], answer: 'SECRET', explanation: 'MORE' },
  ],
});

/** The page as someone reads it. */
const textOf = (markup: string) => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const unescaped = (markdown: string) => markdown.replace(/\\([!-/:-@[-`{-~])/g, '$1');

describe('the words of an outline', () => {
  it('has a word for every kind of segment', () => {
    for (const kind of SEGMENT_KINDS) expect(SEGMENT_WORDS[kind]).toMatch(/^[A-Z]/);
    expect(SEGMENT_WORDS['check-in']).toBe('Check-in');
  });

  it('starts each segment when the ones before it are over', () => {
    expect(startTimes([{ minutes: 5 }, { minutes: 12 }, { minutes: 3 }])).toEqual([0, 5, 17]);
    expect(startTimes([])).toEqual([]);
  });
});

describe('an outline on paper', () => {
  it('names a thing once under To prepare, though three segments use it', () => {
    const uses = (...names: string[]) => segment({ uses: names });
    const o = outlineOf({}, [uses('Whiteboards', 'Reading'), uses('whiteboards'), uses('Whiteboards')]);
    const front = (text: string) => text.split('To prepare')[1]!.split('Day 1')[0]!;
    expect(front(textOf(outlineDoc(o).body.text)).match(/whiteboards/gi)).toHaveLength(1);
    expect(front(outlineMarkdown(o)).match(/whiteboards/gi)).toHaveLength(1);
    expect(front(outlineMarkdown(o))).toContain('- Reading');
  });

  it('leaves out To prepare when nothing is needed', () => {
    expect(outlineDoc(outlineOf()).body.text).not.toContain('To prepare');
    expect(outlineMarkdown(outlineOf())).not.toContain('To prepare');
  });

  it('holds all of the tried sample, on paper and as Markdown', () => {
    const paper = textOf(outlineDoc(outline).body.text).replaceAll('&#39;', "'").replaceAll('&quot;', '"');
    const markdown = unescaped(outlineMarkdown(outline)).replace(/\s+/g, ' ');
    const segments = outline.days.flatMap((day) => day.segments);
    const words = [
      outline.title,
      outline.summary,
      ...outline.objectives,
      ...outline.days.map((day) => day.title),
      ...segments.flatMap((s) => [s.title, s.teacherDoes, s.studentsDo, ...s.uses]),
      ...segments.flatMap((s) => s.checkIns.flatMap((c) => [c.question, c.answer, c.misconception])),
    ];
    for (const each of words) {
      expect(paper).toContain(each.replace(/\s+/g, ' '));
      expect(markdown).toContain(each.replace(/\s+/g, ' '));
    }
  });

  it('gives each segment its start and length', () => {
    const o = outlineOf({}, [segment(), segment({ minutes: 12, kind: 'check-in' })]);
    expect(textOf(outlineDoc(o).body.text)).toContain('5–17 min · Check-in · Talk');
    expect(outlineMarkdown(o)).toContain('### Minute 5: Talk\n\nCheck-in, 12 min');
  });

  it('numbers a day once, though its title has the number already', () => {
    const o = outlineOf({ days: [{ title: 'Day 1: Water', segments: [segment()] }] });
    expect(outlineMarkdown(o)).toContain('## Day 1: Water');
    expect(outlineMarkdown(o) + outlineDoc(o).body.text).not.toContain('Day 1: Day 1');
  });

  it('starts every day on a new page, also the first', () => {
    const day = { title: 'D', segments: [segment()] };
    const { body } = outlineDoc(outlineOf({ days: [day, day, day] }));
    expect(body.text.match(/break-before: page/g)).toHaveLength(3);
  });
});

describe('questions on paper', () => {
  it('gives nothing away on the copy for students', () => {
    const { body } = questionsDoc(secrets(), { answers: false });
    for (const hidden of ['HOWTO', 'LISTEN', 'EXPLAIN', 'SECRET', 'MORE', 'Answer']) {
      expect(body.text).not.toContain(hidden);
    }
    // The right choice looks like the wrong one.
    expect(body.text).toContain('<li>Salt</li><li>Water</li>');
    expect(textOf(body.text)).toContain('Which one?');
    expect(textOf(body.text)).toContain('Why wilt?');
  });

  it('holds no answer, explanation or listenFor of the tried sample on the copy for students', () => {
    const text = textOf(questionsDoc(set, { answers: false }).body.text);
    for (const hidden of [
      ...set.hooks.flatMap((h) => [h.howToUse, h.listenFor]),
      ...set.checkIns.flatMap((c) => [c.explanation, ...(c.choices.length === 0 ? [c.answer] : [])]),
    ]) {
      expect(text).not.toContain(hidden);
    }
  });

  it('gives students lines to write on for opening and open questions, and none under choices', () => {
    const [chosen, open] = secrets().checkIns;
    const linesOn = (change: Partial<QuestionSet>) =>
      questionsDoc({ ...secrets(), hooks: [], checkIns: [], ...change }, { answers: false }).body.text.includes('class="line"');
    expect(linesOn({ hooks: secrets().hooks })).toBe(true);
    expect(linesOn({ checkIns: [open!] })).toBe(true);
    expect(linesOn({ checkIns: [chosen!] })).toBe(false);
  });

  // The one choice would be the answer.
  it('asks a question with a single choice as an open question on the copy for students', () => {
    const one = { question: 'Which one?', choices: ['ONLY'], answer: 'ONLY', explanation: 'Because.' };
    const { body } = questionsDoc({ ...secrets(), hooks: [], checkIns: [one] }, { answers: false });
    expect(body.text).not.toContain('ONLY');
    expect(body.text).not.toContain('<ol type="A">');
    expect(body.text).toContain('class="line"');
  });

  it('gives the teacher the answers, with the letter of the right choice', () => {
    const doc = questionsDoc(secrets(), { answers: true });
    const text = textOf(doc.body.text);
    for (const shown of ['HOWTO', 'LISTEN', 'EXPLAIN', 'MORE', 'Answer: B. Water', 'Answer: SECRET']) {
      expect(text).toContain(shown);
    }
    expect(doc.title).not.toBe(questionsDoc(secrets(), { answers: false }).title);
  });

  it('letters the choices in Markdown, and keeps the answers', () => {
    const markdown = questionsMarkdown(secrets());
    expect(markdown).toContain('\n\nYour copy, with answers. Do not hand it out.\n\n');
    expect(markdown).toContain('- A. Salt\n- B. Water');
    expect(markdown).toContain('Answer: B. Water');
    for (const shown of ['HOWTO', 'LISTEN', 'EXPLAIN', 'SECRET']) expect(markdown).toContain(shown);
  });

  it('leaves out an empty part with its heading', () => {
    const none = { ...secrets(), hooks: [] };
    expect(questionsDoc(none, { answers: true }).body.text).not.toContain('Opening questions');
    expect(questionsMarkdown(none)).not.toContain('Opening questions');
    expect(questionsMarkdown({ ...secrets(), checkIns: [] })).not.toContain('Check-in questions');
  });
});

describe('what was typed', () => {
  const typed = '# Cells *and* <b>more</b> #';

  it('comes out as typed in a Markdown heading', () => {
    const first = outlineMarkdown(outlineOf({ title: typed })).split('\n')[0]!;
    expect(first).toBe('# # Cells \\*and\\* \\<b>more\\</b> \\#');
    expect(unescaped(first)).toBe(`# ${typed}`);
    expect(questionsMarkdown({ ...secrets(), title: typed }).split('\n')[0]).toBe(first);
  });

  it('comes out as typed in Markdown text and lists', () => {
    const o = outlineOf({ summary: '# not a heading', objectives: ['- not *a* list\n1. nor this'] });
    const markdown = outlineMarkdown(o);
    expect(markdown).toContain('\n\\# not a heading\n');
    expect(markdown).toContain('- \\- not \\*a\\* list  \n  1\\. nor this');
  });

  it('comes out as typed on paper', () => {
    const doc = outlineDoc(outlineOf({ title: typed }));
    expect(doc.title).toBe(typed);
    expect(doc.body.text).toContain('# Cells *and* &lt;b&gt;more&lt;/b&gt; #');
    expect(doc.body.text).not.toContain('<b>more');
  });
});
