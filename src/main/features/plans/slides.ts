import { rm } from 'node:fs/promises';
import { sep } from 'node:path';
import { slideDeckSchema, type SlideDeck } from '../../../shared/draft-formats';
import { buildSlides } from '../../handoff/slides/build';
import { PlainError } from '../../plain-error';
import type { HandoffParts } from '../handoff';
import type { Approver } from '../handoff/approve';
import { firstMissing } from './missing';

/** In the words of the slides' editor. */
export const missingInSlides = (content: unknown): string | null =>
  firstMissing(slideDeckSchema, content, {
    whole: 'The deck',
    rows: { slides: 'slide', bullets: 'line', columns: 'column', rows: 'row' },
    needs: {
      title: 'a title',
      slides: 'at least one slide',
      bullets: 'a list of lines',
      'bullets[]': 'text',
      'columns[]': 'a heading',
      'rows[]': 'text in a cell',
      answer: 'an answer',
      notes: 'text in its notes',
      pictureIdea: 'a picture idea',
    },
    many: { slides: 'slides', bullets: 'lines of text' },
    otherwise: 'Something in these slides is missing or too long.',
  });

/** Approved slides are a file in the folder of their unit, and nothing in the database but where it was put. */
export const slidesApprover = ({ files }: HandoffParts): Approver => ({
  // The library says itself that it has a new file.
  tables: [],
  missing: missingInSlides,
  async prepare({ content, unitId }) {
    if (unitId === null) throw new PlainError('Choose a unit for these slides first. The PowerPoint file goes into its folder.');
    const deck = content as SlideDeck;
    return files.addFile(unitId, `${deck.title}.pptx`, buildSlides(deck));
  },
  takeBack: (prepared) => rm((prepared as { path: string }).path, { force: true, maxRetries: 3 }),
  // Inside the library folder a file of a unit is always at course/unit/file, each spelled as on the disk.
  approve: ({ prepared }) => (prepared as { path: string }).path.split(sep).slice(-3).join('/'),
});
