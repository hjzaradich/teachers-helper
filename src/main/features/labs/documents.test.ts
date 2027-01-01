import { describe, expect, it } from 'vitest';
import type { LabContent } from '../../../shared/content-formats';
import type { Lab, LabRun } from '../../../shared/contract/labs';
import { blankLab } from '../../../shared/lab-record';
import { DRAFT_NOTE, LEVELS, ROUNDED_NOTE } from '../../../shared/labs/words';
import { starterLabs } from '../../content';
import type { PrintDoc } from '../../printing/printer';
import { handout, prepSheet, teacherNotes } from './documents';

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();
/** What can be read on the paper, with a space between blocks. */
const textOf = ({ body }: PrintDoc) =>
  flat(body.text.replace(/<[^>]*>/g, ' ').replace(/&[^;\s]+;/g, (entity) => ENTITIES[entity] ?? entity));

const levels = LEVELS.map(({ level }) => level);
const enzymes = starterLabs.find(({ key }) => key === 'enzymes')!.lab;
const enzymesWith = (change: Partial<LabContent>): LabContent => ({ ...enzymes, ...change });
const blank = (change: Partial<LabContent> = {}): LabContent => ({ ...blankLab('Pond water'), ...change });
const labOf = (content: LabContent, verified = true): Lab => ({
  id: 'l', content, unitId: null, source: 'starter', verified,
  safety: { sds: null, risks: null, actions: null, 'trial-run': null }, runs: [],
});
const run: LabRun = { id: 'r', labId: 'l', date: '2027-03-02', sections: 5, groupsPerSection: 9, sparePercent: 10 };

describe('the handout', () => {
  it.each(levels)('%s: has the question, every precaution and no answer, teacher note or cost', (level) => {
    for (const { lab } of starterLabs) {
      const text = textOf(handout(lab, level));
      expect(text).toContain(lab.title);
      expect(text).toContain(flat(lab.drivingQuestion));
      for (const h of lab.hazards) expect(text).toContain(flat(h.precaution));
      for (const q of lab.analysisQuestions) {
        expect(text).toContain(flat(q.question));
        if (q.answer) expect(text).not.toContain(flat(q.answer));
      }
      for (const part of lab.teacherNotes.split(/\n+/)) if (part.length > 20) expect(text).not.toContain(flat(part));
      expect(text).not.toMatch(/\$|cost/i);
      expect(text.indexOf('Stay safe')).toBeLessThan(text.indexOf(flat(lab.procedures[level].intro)));
    }
  });

  it('has steps and tables to fill in at the full level, and room to plan at the others', () => {
    const full = handout(enzymes, 'full');
    for (const step of enzymes.procedures.full.steps) expect(textOf(full)).toContain(step);
    expect(textOf(full)).toContain('At 30 seconds (mL)');
    expect(textOf(full)).not.toContain('Your plan');
    for (const level of ['questionOnly', 'studentDesigned'] as const) {
      const doc = handout(enzymes, level);
      for (const step of enzymes.procedures.full.steps) expect(textOf(doc)).not.toContain(step);
      expect(textOf(doc)).not.toContain('At 30 seconds (mL)');
      expect(textOf(doc)).toContain('Your plan');
      expect(textOf(doc)).toContain('Your data table');
      expect(doc.body.text).toContain('class="draw"');
    }
  });

  it('prints steps she wrote at an open level, and still leaves room to plan', () => {
    const procedures = { ...enzymes.procedures, questionOnly: { intro: '', steps: ['Ask before you start.', ' '] } };
    const doc = handout(enzymesWith({ procedures }), 'questionOnly');
    expect(textOf(doc)).toContain('Ask before you start.');
    expect(textOf(doc)).toContain('Your plan');
  });

  it('gives amounts only for what one group gets, and names what is shared', () => {
    const text = textOf(handout(enzymes, 'full'));
    expect(text).toContain('Hydrogen peroxide, 3%: 30 mL');
    expect(text).toContain('Dish soap: 5 drops');
    expect(text).toContain('Paper towels: 6');
    expect(text).toContain('Test tube (16 × 150 mm): 10');
    expect(text).toContain('Shared by the class Masking tape for labels');
    expect(text).not.toContain('Masking tape for labels:');
    expect(text).not.toContain('hair developer'); // the note is for who buys it
  });

  it('leaves out what is for the teacher, and gives no part of a thing as an amount', () => {
    expect(textOf(handout(enzymes, 'full'))).not.toContain('Hot plate');
    const item = (name: string, perGroup: number, note = '') => ({ name, perGroup, note });
    const equipment = [item('Scale', 0.5), item('Spoon', 1.5), item('Hood', 1, 'for the teacher.'), item('Lens', 2)];
    const text = textOf(handout(blank({ equipment }), 'full'));
    expect(text).toContain('Lens: 2');
    expect(text).toContain('Shared by the class Scale Spoon');
    expect(text).not.toMatch(/0\.5|1\.5|Hood/);
  });

  it('prints the hazard itself if it has no precaution yet', () => {
    const hazards = [
      { hazard: 'The water can hold germs.', precaution: ' ' },
      { hazard: 'Slippery bank.', precaution: 'Stay on the path.' },
      { hazard: '', precaution: '' },
    ];
    for (const level of levels) {
      const doc = handout(blank({ hazards }), level);
      expect(textOf(doc)).toContain('Stay safe The water can hold germs. Stay on the path.');
      expect(doc.body.text).not.toMatch(/<li>\s*<\/li>/);
    }
  });

  it('never shows an answer whose question is not written yet', () => {
    const analysisQuestions = [{ question: '', answer: 'Secret' }, { question: 'What did you see?', answer: '' }];
    expect(textOf(handout(blank({ analysisQuestions }), 'full'))).not.toContain('Secret');
  });

  it('gives a table without rows some to write in, and leaves out one that is empty', () => {
    const dataTables = [
      { title: 'Counts', columns: ['Sample', 'Algae'], rows: [] },
      { title: 'Later', columns: [], rows: [] },
      { title: '', columns: ['', ''], rows: [['', '']] },
    ];
    const doc = handout(blank({ dataTables }), 'full');
    expect(textOf(doc)).toContain('Counts Sample Algae');
    expect(textOf(doc)).not.toContain('Later');
    expect(doc.body.text.match(/<table/g)).toHaveLength(1);
    expect(doc.body.text.match(/<td>/g)!.length).toBeGreaterThan(4);
  });
});

it('leaves the empty parts of a half-written lab out, with their headings', () => {
  const empty = {
    equipment: [{ name: '', perGroup: 1, note: '' }],
    materials: [],
    analysisQuestions: [{ question: ' ', answer: '' }],
    hazards: [{ hazard: '', precaution: '' }],
    prepSteps: [{ text: ' ', daysBefore: 1 }],
  };
  for (const content of [blank(), blank(empty)]) {
    const headings = ({ body }: PrintDoc) => [...body.text.matchAll(/<h[23][^>]*>([^<]*)/g)].map(([, text]) => text);
    expect(headings(handout(content, 'full'))).toEqual([]);
    expect(headings(handout(content, 'questionOnly'))).toEqual(['Your plan', 'Your data table']);
    expect(headings(teacherNotes(labOf(content)))).toEqual([]);
    expect(headings(prepSheet(content, run))).toEqual([]);
    for (const doc of [...levels.map((l) => handout(content, l)), teacherNotes(labOf(content)), prepSheet(content, run)]) {
      expect(doc.body.text).not.toMatch(/<(li|ul|ol|tbody|p)[^>]*>\s*<\/\1>/);
    }
  }
});

describe('the teacher notes', () => {
  it('have the steps, hazards, answers, notes and prep steps', () => {
    for (const { lab } of starterLabs) {
      const text = textOf(teacherNotes(labOf(lab)));
      for (const step of lab.procedures.full.steps) expect(text).toContain(flat(step));
      for (const h of lab.hazards) expect(text).toContain(`${flat(h.hazard)} ${flat(h.precaution)}`);
      for (const q of lab.analysisQuestions) expect(text).toContain(flat(q.answer));
      for (const line of lab.teacherNotes.split('\n')) expect(text).toContain(flat(line.replace(/^- /, '')));
      for (const step of lab.prepSteps) expect(text).toContain(flat(step.text));
    }
  });

  it('say that the lab is a draft until she has read it', () => {
    expect(textOf(teacherNotes(labOf(enzymes, false))).startsWith(DRAFT_NOTE)).toBe(true);
    expect(textOf(teacherNotes(labOf(enzymes)))).not.toContain(DRAFT_NOTE);
  });

  it('keep an answer without a question, and number the others as the handout does', () => {
    const analysisQuestions = [{ question: '', answer: 'Algae' }, { question: 'What did you see?', answer: 'Insects' }];
    const doc = teacherNotes(labOf(blank({ analysisQuestions })));
    expect(textOf(doc)).toContain('Algae');
    expect(doc.body.text.match(/<li>/g)).toHaveLength(1);
  });
});

describe('the prep sheet', () => {
  it('has the run, the scaled materials, the equipment and dated prep, each with a box', () => {
    const doc = prepSheet(enzymes, run);
    const text = textOf(doc);
    expect(text).toContain('Tuesday, March 2, 2027');
    expect(text).toContain('5 sections');
    expect(text).toContain('9 groups in each');
    expect(text).toContain('10% spare');
    expect(text).toContain('Hydrogen peroxide, 3% 1.49 L Read its Safety Data Sheet. Ordinary drugstore');
    expect(text).toContain(ROUNDED_NOTE);
    expect(text).toContain('Hot plate 2 For the teacher only');
    // Across the end of a short month.
    expect(text).toContain('Tuesday, February 23, 2027 Check supplies');
    expect(text).toContain('Sunday, February 28, 2027 Do a full trial run');
    const rows = enzymes.materials.length + enzymes.equipment.length + enzymes.prepSteps.length;
    expect(doc.body.text.match(/class="tick"/g)).toHaveLength(rows);
  });

  it('puts prep in the order it is done', () => {
    const prepSteps = [{ text: 'Fill', daysBefore: 0 }, { text: 'Order', daysBefore: 9 }, { text: 'Mix', daysBefore: 1 }];
    const text = textOf(prepSheet(blank({ prepSteps }), run));
    expect(text).toMatch(/Order.*Mix.*Fill/);
  });

  it('keeps a material that has no name yet', () => {
    const materials = [{ name: '', amount: 2, unit: 'g', per: 'run', sds: true, note: '' } as const];
    expect(textOf(prepSheet(blank({ materials }), run))).toContain('No name yet 2.2 g Read its Safety Data Sheet.');
  });
});

it('treats what she typed as text', () => {
  const typed = '<b>Salt</b> & "water"';
  const content = blank({ title: typed, drivingQuestion: typed, teacherNotes: typed });
  for (const doc of [handout(content, 'full'), teacherNotes(labOf(content)), prepSheet(content, run)]) {
    expect(doc.body.text).not.toContain('<b>');
    expect(textOf(doc)).toContain(typed);
  }
});
