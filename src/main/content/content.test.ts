import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  SCHOOL_QUESTION_KEYS,
  schoolQuestionSchema,
  starterChecklistSchema,
  starterLabSchema,
} from '../../shared/content-formats';
import { equipmentFor, scaleMaterials } from '../../shared/labs/scale';

const read = (path: string): unknown => JSON.parse(readFileSync(join(__dirname, path), 'utf8'));
const labFiles = readdirSync(join(__dirname, 'labs'));
const labs = labFiles.map((file) => starterLabSchema.parse(read(`labs/${file}`)));
const unique = (values: string[]) => expect(new Set(values).size).toBe(values.length);

describe('starter labs', () => {
  it('has all nine', () => {
    expect(labs.map((lab) => lab.key).sort()).toEqual([
      'campus-ecology',
      'cell-transport',
      'cellular-respiration',
      'dna-extraction',
      'enzymes',
      'gel-electrophoresis',
      'heart-rate-recovery',
      'natural-selection',
      'photosynthesis',
    ]);
  });

  it.each(labs.map((lab, i) => ({ key: lab.key, file: labFiles[i], lab: lab.lab })))(
    '$key is complete and has its hazards and prep written',
    ({ key, file, lab }) => {
      expect(file).toBe(`${key}.json`);
      expect(lab.hazards.length).toBeGreaterThan(0);
      expect(lab.prepSteps.length).toBeGreaterThan(0);
      expect(lab.analysisQuestions.every((q) => q.answer !== '')).toBe(true);
      expect(lab.prepSteps.some((step) => step.text.toLowerCase().includes('trial run'))).toBe(true);
      // Both open levels need the teacher's approval before students start.
      expect(lab.procedures.questionOnly.intro).toContain('Your teacher must approve');
      expect(lab.procedures.studentDesigned.intro).toContain('Your teacher must approve');
      unique(lab.materials.map((m) => m.name));
      unique(lab.equipment.map((e) => e.name));
      // Chemicals with a Safety Data Sheet to read must be named in a prep step.
      if (lab.materials.some((m) => m.sds)) {
        expect(lab.prepSteps.some((step) => step.text.includes('Safety Data Sheet'))).toBe(true);
      }
    },
  );

  it.each([1, 2, 3, 4, 5])('has enough glycerol for the samples and practice dye of %i sections', (sections) => {
    const { lab } = labs.find(({ key }) => key === 'gel-electrophoresis')!;
    for (const groupsPerSection of [6, 8, 10]) {
      const glycerol = scaleMaterials(lab, { sections, groupsPerSection, sparePercent: 0 }).find((m) => m.name === 'Glycerol')!;
      // The teacher notes: 0.5 mL in each of five tubes, and 0.5 mL of practice dye for every 10 groups.
      const needed = 5 * 0.5 + Math.ceil((sections * groupsPerSection) / 10) * 0.5;
      expect(glycerol.total).toBeGreaterThanOrEqual(needed);
    }
  });

  it('counts what every class uses again as equipment, so that it is not multiplied by the sections', () => {
    for (const { lab } of labs) expect(lab.materials.filter((m) => /\bagain\b|reus/i.test(m.note))).toEqual([]);
    const { lab } = labs.find(({ key }) => key === 'natural-selection')!;
    const seeds = equipmentFor(lab, 8).filter(({ name }) => /beans|kernels/.test(name));
    expect(seeds.map(({ name, count }) => [name, count])).toEqual([
      ['Dried large lima beans, set of 60', 8],
      ['Unpopped popcorn kernels, set of 200', 8],
    ]);
  });

  it('spells equipment one way in every lab, because the lab finder matches by name', () => {
    const names = [...new Set(labs.flatMap((lab) => lab.lab.equipment.map((e) => e.name)))];
    unique(names.map((name) => name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/s$/, '')));
  });
});

describe('other starter content', () => {
  it('has valid checklists', () => {
    const checklists = z.array(starterChecklistSchema).parse(read('checklists.json'));
    unique(checklists.map((c) => c.key));
  });

  it('has every school question in order', () => {
    const questions = z.array(schoolQuestionSchema).parse(read('school-questions.json'));
    expect(questions.map((q) => q.key)).toEqual([...SCHOOL_QUESTION_KEYS]);
  });

  it('has the four safety steps in order', () => {
    const step = z.strictObject({ key: z.string(), title: z.string().min(1), detail: z.string().min(1) });
    const steps = z.array(step).parse(read('safety-check.json'));
    expect(steps.map((s) => s.key)).toEqual(['sds', 'risks', 'actions', 'trial-run']);
  });

  // Milestone 2 builds the real schemas for these two. Until then this is their shape.
  it('has valid rubric templates', () => {
    const level = z.strictObject({ points: z.int().min(0), description: z.string().min(1) });
    const criterion = z.strictObject({
      name: z.string().min(1),
      weight: z.number().positive(),
      levels: z.array(level).min(2),
    });
    const rubric = z.strictObject({ key: z.string(), title: z.string(), criteria: z.array(criterion).min(1) });
    const rubrics = z.array(rubric).parse(read('rubrics.json'));
    expect(rubrics.map((r) => r.key)).toEqual(['lab-report', 'claim-evidence-reasoning', 'model', 'project']);
    for (const { levels } of rubrics.flatMap((r) => r.criteria)) {
      expect(levels.map((l) => l.points)).toEqual([4, 3, 2, 1]);
    }
  });

  it('has a valid comment bank', () => {
    const entry = z.strictObject({
      kind: z.enum(['praise', 'next-step', 'misconception']),
      topic: z.string().min(1),
      // {name} is replaced by the student's preferred name.
      text: z.string().includes('{name}'),
      unit: z.string().min(1).optional(),
    });
    const entries = z.array(entry).parse(read('comments.json'));
    unique(entries.map((e) => e.text));
    // Topic labels are counted in "What came up", so each misconception needs its own.
    unique(entries.filter((e) => e.kind === 'misconception').map((e) => e.topic));
  });
});
