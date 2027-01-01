import { describe, expect, it } from 'vitest';
import type { LabContent } from '../../../shared/content-formats';
import type { Lab, LabRun } from '../../../shared/contract/labs';
import { blankLab } from '../../../shared/lab-record';
import { DRAFT_NOTE, handoutGaps, LEVELS, ROUNDED_NOTE } from '../../../shared/labs/words';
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

  it.each(levels)('%s: names every material and every piece of equipment of each starter lab', (level) => {
    for (const { lab } of starterLabs) {
      const text = textOf(handout(lab, level));
      for (const { name } of [...lab.materials, ...lab.equipment]) expect(text, lab.title).toContain(flat(name));
    }
  });

  it('gives amounts only for what one group gets, and sets apart what is shared and what the teacher handles', () => {
    const material = (name: string, per: 'group' | 'section' | 'run', note = '') =>
      ({ name, amount: 7, unit: 'mL', per, sds: false, note }) as const;
    const item = (name: string, perGroup: number, note = '') => ({ name, perGroup, note });
    const text = textOf(handout(blank({
      materials: [
        material('Water', 'group', 'Buy it. Not for the teacher.'), material('Dye', 'section'), material('Salt', 'run'),
        material('Acid', 'group', 'For the teacher, to mix.'), material('Base', 'run', ' for the teacher'),
      ],
      equipment: [item('Lens', 2), item('Scale', 0.5), item('Spoon', 1.5), item('Hood', 1, 'For the teacher.')],
    }), 'full'));
    expect(text).toContain(
      'Materials for one group Water: 7 mL Lens: 2 Shared by the class: Dye; Salt; Scale; Spoon Your teacher handles: Acid; Base; Hood',
    );
    expect(text.match(/\d/g)).toEqual(['7', '2']);
    expect(text).not.toContain('Buy it');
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

  it('has no part that the panel says is missing, and every other one', () => {
    const procedures = { ...blankLab('x').procedures, questionOnly: { intro: 'Plan it.', steps: [] } };
    for (const hazards of [[], [{ hazard: '', precaution: ' ' }], [{ hazard: 'Glass', precaution: '' }]]) {
      for (const level of levels) {
        const lab = blank({ hazards, procedures });
        const gaps = handoutGaps(lab, level).join(' ');
        const text = textOf(handout(lab, level));
        expect(gaps.includes('Stay safe')).toBe(!text.includes('Stay safe'));
        expect(gaps.includes('What to do')).toBe(!text.includes('What to do'));
      }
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

  it('list what one group needs, with what an amount is for if it is not for a group', () => {
    const material = (name: string, per: 'group' | 'section' | 'run', sds = false) =>
      ({ name, amount: 7, unit: 'mL', per, sds, note: `About ${name}.` }) as const;
    const text = textOf(teacherNotes(labOf(blank({
      materials: [material('Water', 'group'), material('Dye', 'section', true), material('Salt', 'run')],
      equipment: [
        { name: 'Lens', perGroup: 2, note: 'Plastic.' }, { name: 'Scale', perGroup: 0.125, note: '' },
        { name: 'Jug', perGroup: 0.4, note: '' },
      ],
    }))));
    expect(text).toContain('Water 7 mL About Water. Dye 7 mL per class section Read its Safety Data Sheet. About Dye.');
    expect(text).toContain('Salt 7 mL for all sections together About Salt.');
    expect(text).toContain('Lens 2 per group Plastic. Scale 1 for 8 groups Jug 0.4 per group');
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
    expect(text).toContain('Hydrogen peroxide, 3% 1.49 L Read its Safety Data Sheet.');
    expect(text).toContain(ROUNDED_NOTE);
    expect(text).toContain('Hot plate 2');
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

  it('keeps equipment that has only a count, as the teacher notes do', () => {
    const equipment = [{ name: '', perGroup: 2, note: '' }];
    expect(textOf(prepSheet(blank({ equipment }), run))).toContain('No name yet 18');
    expect(textOf(teacherNotes(labOf(blank({ equipment }))))).toContain('No name yet 2 per group');
    expect(textOf(handout(blank({ equipment }), 'full'))).not.toContain('No name yet');
  });

  it.each([true, false])('keeps a material that has only an amount, also if it is marked: %s', (sds) => {
    const materials = [{ name: '', amount: 2, unit: 'g', per: 'run', sds, note: '' } as const];
    expect(textOf(prepSheet(blank({ materials }), run))).toContain('No name yet 2.2 g');
    expect(textOf(teacherNotes(labOf(blank({ materials }))))).toContain('No name yet 2 g for all sections together');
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
