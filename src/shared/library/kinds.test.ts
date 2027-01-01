import { expect, it } from 'vitest';
import { guessKind } from './kinds';

it.each([
  ['Syllabus.pdf', 'other'],
  ['collaboration.docx', 'other'],
  ['Enzyme_Lab_v2.docx', 'lab'],
  ['Lab 3.pptx', 'slides'],
  ['unit test.pdf', 'quiz'],
  ['Worksheet1.pdf', 'handout'],
  ['Chapter 4.pdf', 'reading'],
  ['EnzymeLab.docx', 'lab'],
  ['LAB REPORT.docx', 'lab'],
  ['Mitosis.KEY', 'slides'],
  ['Chapter 4 quiz.docx', 'quiz'],
  ['latest contest.pdf', 'other'],
  ['lab', 'lab'],
  ['', 'other'],
] as const)('%s is %s', (name, kind) => expect(guessKind(name)).toBe(kind));
