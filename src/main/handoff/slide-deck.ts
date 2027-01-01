import { z } from 'zod';
import { lessonOutlineSchema, slideDeckSchema, type SlideDeck } from '../../shared/draft-formats';
import type { HandoffJob } from './formats';
import { limitList, toOutputSchema } from './output-schema';

export const slideDeckInputSchema = z
  .strictObject({
    /** An outline she has approved. */
    outline: lessonOutlineSchema,
    /** Which day of the outline the slides are for, counted from 1, or null for all of it. */
    day: z.int().min(1).max(10).nullable(),
    /** The most slides she wants, or null if she did not say. */
    maxSlides: z.int().min(3).max(40).nullable(),
    notes: z.string().trim().max(2000),
  })
  .refine((input) => input.day === null || input.day <= input.outline.days.length, {
    message: 'The outline has no such day',
  });
export type SlideDeckInput = z.infer<typeof slideDeckInputSchema>;

const INSTRUCTIONS = `Write the content of a slide deck for a high-school biology class, from a lesson outline the teacher has approved. The teacher's app turns what you write into a PowerPoint file, so write the words only and do not make a file of slides yourself. The teacher reviews the deck before using it.

What the input means
- outline: the approved lesson. Each day has timed segments, with what the teacher and the students do and the questions to ask.
- day: which day the slides are for, counted from 1. Use only that day, and the other days only to know what comes before and after. null means all days.
- maxSlides: the most slides there may be. null means they did not say. Then use about one slide for every 4 to 5 minutes of class, and never more than 40.
- notes: anything else they want.

What goes on the slides
- Follow the outline's order and keep its content. Do not add topics. If something in the outline is wrong, write it correctly and say so in your note.
- Slides are for students to look at while the teacher talks or while they work: the question to think about, the steps of a task, a key idea, a comparison. What the teacher says goes in \`notes\`.
- Nothing on a slide is written for the teacher: no timings such as "5 min, hook", no names of wrong ideas, no "listen for".
- When students are meant to find something out themselves, no slide before that gives it away, and that includes titles. The notes of the slide that shows it say when to put it up.
- Leave out what does not need a slide. A segment in which students talk may need only its question.

How to fill in the output
- \`kind\`:
  - "title" for the first slide and, if the deck covers several days, the first slide of each day.
  - "question" for a slide that asks students something. Its question goes in \`title\`, or in \`bullets\` if it is longer than one line.
  - "content" for everything else, including directions for a task.
- \`title\`: short, and says the point of the slide. "Water moves toward more solute" is better than "Osmosis". At most about 10 words.
- \`bullets\`: at most 5, each at most about 15 words, readable from the back of the room. Leave the bullet signs and numbers out. An empty list is fine. If a slide needs more, make it two slides.
- \`tables\`: one table if students need to compare things, otherwise an empty list. Every row has one cell for each column. Cells hold a few words. Leave a cell as "" if students fill it in, and give the answers in \`notes\`. Fill in the cells they start from.
- \`pictureIdea\`: a picture or simple diagram that would help, described so that the teacher could draw or find it. The app shows this to the teacher and not to students, so the slide must make sense without the picture. Leave it as "" when words are enough. Do not give links.
- \`answer\`: for every "question" slide, the answer. The app puts it in the speaker notes. Never put the answer on the same slide. For other kinds leave it as "", and if such a slide asks something in passing, give the answer in \`notes\`.
- \`notes\`: what the teacher says or does during this slide, how long it takes, and what to listen for. Short enough to glance at. Every slide with an activity says how students work and when to move on.
- Write plain text. No Markdown, HTML or LaTeX, because the app shows it as it is. Write units and symbols as characters: °C, CO₂, →.

Keep to these
- Do not put steps for a lab with chemicals, heat, glass, blades, living things, food or body measurements on a slide. If the outline has such a lab, make one slide with its question, and say in the notes that students work from the lab handout.
- Do not ask students to tell about their own or their family's health, body, traits, ancestry or beliefs.
- Do not invent sources, study results or links. If data is made up, the slide says so.

In the note, tell the teacher in a short paragraph what you changed or left out, which slides most need a picture, and what to look at first.`;

export function slideDeckJob(id: string, title: string, input: SlideDeckInput): HandoffJob {
  const parsed = slideDeckInputSchema.parse(input);
  const outputSchema = toOutputSchema(slideDeckSchema);
  if (parsed.maxSlides !== null) limitList(outputSchema, 'slides', { max: parsed.maxSlides });
  return {
    id,
    type: 'slide-deck',
    title,
    instructions: INSTRUCTIONS,
    input: parsed,
    attachments: [],
    outputSchema,
    outputRules: [{ kind: 'cell-per-column', path: 'slides[].tables[]', rows: 'rows', columns: 'columns' }],
  };
}

/** What fits the format but deserves a second look, in words for the teacher. */
export function lookAtSlides(deck: SlideDeck, input: SlideDeckInput): string[] {
  const found: string[] = [];
  if (input.maxSlides !== null && deck.slides.length > input.maxSlides) {
    found.push(`There are ${deck.slides.length} slides, and you asked for at most ${input.maxSlides}.`);
  }
  deck.slides.forEach((slide, i) => {
    const words = [...slide.bullets, ...slide.tables.flatMap((table) => [table.columns, ...table.rows].flat())]
      .join(' ')
      .split(/\s+/).length;
    if (slide.kind === 'question' && !slide.answer) found.push(`The question on slide ${i + 1} has no answer.`);
    if (slide.kind !== 'question' && slide.answer) {
      found.push(`Slide ${i + 1} has an answer but is not marked as a question.`);
    }
    if (words > 90) found.push(`Slide ${i + 1} has a lot of text for a slide.`);
  });
  return found;
}
