import type { MaterialKind } from '../contract/library';

/** What she reads for each kind, in the order a menu lists them. */
export const KIND_LABELS: Record<MaterialKind, string> = {
  slides: 'Slides',
  handout: 'Handout',
  lab: 'Lab',
  quiz: 'Quiz',
  reading: 'Reading',
  other: 'Other',
};

const SLIDE_FILES = /\.(pptx?|ppsx?|key|odp)$/i;

// The first that fits counts: a quiz on a lab is a quiz, and a worksheet for chapter 4 is a handout.
const WORDS: [MaterialKind, RegExp][] = [
  ['slides', /^(slides?|slideshow|powerpoint)$/],
  ['quiz', /^(quiz|quizzes|tests?|pretest|posttest|exams?|midterm)$/],
  ['lab', /^(labs?|laboratory|experiments?)$/],
  ['handout', /^(handouts?|worksheets?|homework|packets?)$/],
  ['reading', /^(readings?|chapters?|articles?|textbook)$/],
];

/** A guess from the name alone. Whole words only, so that a syllabus is not a lab. */
export function guessKind(fileName: string): MaterialKind {
  if (SLIDE_FILES.test(fileName)) return 'slides';
  const words = fileName
    .replace(/\.[^.]*$/, '')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2') // EnzymeLab
    .toLowerCase()
    .split(/[^\p{L}]+/u);
  return WORDS.find(([, word]) => words.some((w) => word.test(w)))?.[0] ?? 'other';
}
