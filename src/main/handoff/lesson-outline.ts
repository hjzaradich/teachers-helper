import { z } from 'zod';
import { lessonOutlineSchema, type LessonOutline } from '../../shared/draft-formats';
import type { HandoffJob } from './formats';
import { limitList, toOutputSchema } from './output-schema';

/** What the teacher fills in to ask for a lesson, and what the app adds from the unit's folder. */
export const lessonOutlineInputSchema = z.strictObject({
  topic: z.string().trim().min(1).max(500),
  unit: z.string().trim().max(200),
  classMinutes: z.int().min(10).max(300),
  days: z.int().min(1).max(10),
  /** Teaching materials from the unit, never student work. */
  materials: z
    .array(
      z.strictObject({
        title: z.string().trim().min(1).max(255),
        text: z.string().max(20_000),
        /** False if the app sent only the beginning. */
        complete: z.boolean(),
      }),
    )
    .max(20),
  /** Topic labels from the comment bank that she ticked. Only the labels: no counts, classes or students. */
  misconceptions: z.array(z.string().trim().min(1).max(200)).max(20),
  notes: z.string().trim().max(2000),
});
export type LessonOutlineInput = z.infer<typeof lessonOutlineInputSchema>;

const INSTRUCTIONS = `Plan one lesson for a high-school biology class as a timed outline. The teacher reviews and edits it, then teaches from it. A slide deck may be made from it later.

What the input means
- topic and unit: what the lesson is about. unit may be empty.
- classMinutes and days: the lesson runs over this many class days of this many minutes each.
- materials: titles and text of things the teacher already has for this unit. complete is false when the text is only the beginning. The list may be empty.
- misconceptions: the teacher's short labels for things students got wrong before. A label names a topic, or states the right idea, so work out which wrong idea lies behind it. The list may be empty.
- notes: anything else they want.

The shape of the lesson
- \`days\` has exactly as many entries as the days in the input. Each day works on its own: it opens, does something, and closes.
- The minutes of a day's segments add up to exactly classMinutes. Add them up for every day before you finish. Count the time it takes to hand things out, move into groups and pack up.
- Open each day with a \`hook\` that raises a question students can think about without knowing the answer, and close each day with a \`wrap-up\` that comes back to it. On later days the hook also picks up what was learned before.
- Students do something with the ideas early. Do not plan more than about 12 minutes of listening in one stretch.
- Order the ideas so that each one rests on the one before. Plan less content and more thinking when time is short, and say in your note what you left out.

How to fill in the output
- \`objectives\`: 2 to 5 things students can do by the end, each starting with a verb you could see or check, such as explain, predict or compare. Not "understand" or "know". Every objective is worked on in some segment and checked by some question.
- \`kind\`: hook, teach (the teacher explains or shows), activity (students make, sort, model or investigate), discussion, practice (students use the idea on new questions), check-in (the whole segment is for finding out what students think), or wrap-up.
- \`teacherDoes\` and \`studentsDo\`: specific enough to teach from. Write the key question, the example or the explanation itself and not only that there is one. Say how students work: alone, in pairs, in groups or as a class.
- \`uses\`: what the segment needs. When you use one of the teacher's materials, write its title exactly as it is in the input. Also list ordinary things such as mini whiteboards. Never list a handout, video or website that is neither in the input nor made from what you wrote here.
- \`checkIns\`: questions that show what students think while there is still time to react. At least two each day. \`answer\` gives a full answer in student words and, for a question that people often get wrong, what the usual wrong answer means.
- \`misconception\`: if a question brings out the wrong idea behind one of the labels in the input, write that label exactly as it is there. Otherwise leave it as "". Every label gets at least one question, and the lesson has students meet evidence against the wrong idea, not only hear that it is wrong. If a label is unclear or does not belong to this topic, leave it out and say so in your note.
- Use the teacher's materials where they fit, and do not contradict them in wording or level. If one of them has a mistake in the biology, do not repeat it, and tell the teacher in your note.
- Write plain text. No Markdown, HTML or LaTeX, because the app shows it as it is. Write units and symbols as characters: °C, CO₂, →.

Keep to these
- Do not write steps for a lab with chemicals, heat, glass, blades, living things, food or body measurements. If a lab belongs in the lesson, name it in the segment, leave time for it, and say in your note that it needs to be planned in the app's lab kit, where its safety check is done. Paper models, cards, drawings, data to read and short movement in the room are fine.
- Do not ask students to tell about their own or their family's health, body, traits, ancestry or beliefs. Use made-up people or data.
- Invented data is fine if the text says it is made up. Do not invent sources, study results or links.
- Do not name state or national standards unless the teacher gave them.

In the note, tell the teacher in a short paragraph what you assumed, what they need to prepare, and what to look at first.`;

export function lessonOutlineJob(id: string, title: string, input: LessonOutlineInput): HandoffJob {
  const parsed = lessonOutlineInputSchema.parse(input);
  const outputSchema = toOutputSchema(lessonOutlineSchema);
  limitList(outputSchema, 'days', { min: parsed.days, max: parsed.days });
  return {
    id,
    type: 'lesson-outline',
    title,
    instructions: INSTRUCTIONS,
    input: parsed,
    attachments: [],
    outputSchema,
    outputRules: [],
  };
}

/** What fits the format but deserves a second look, in words for the teacher. */
export function lookAtOutline(outline: LessonOutline, input: LessonOutlineInput): string[] {
  const found: string[] = [];
  if (outline.days.length !== input.days) {
    found.push(`You asked for ${input.days} days, and the outline covers ${outline.days.length}.`);
  }
  outline.days.forEach((day, i) => {
    const minutes = day.segments.reduce((sum, segment) => sum + segment.minutes, 0);
    if (minutes !== input.classMinutes) {
      found.push(`Day ${i + 1} adds up to ${minutes} minutes, and your class is ${input.classMinutes}.`);
    }
    if (day.segments.every((segment) => segment.checkIns.length === 0)) {
      found.push(`Day ${i + 1} has no check-in question.`);
    }
  });
  const checkIns = outline.days.flatMap((day) => day.segments).flatMap((segment) => segment.checkIns);
  const brought = new Set(checkIns.map((checkIn) => checkIn.misconception));
  for (const name of input.misconceptions) {
    if (!brought.has(name)) found.push(`No check-in question is about “${name}”.`);
  }
  return found;
}
