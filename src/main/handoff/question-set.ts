import { z } from 'zod';
import { questionSetSchema, type QuestionSet } from '../../shared/draft-formats';
import type { HandoffJob } from './formats';
import { limitList, toOutputSchema } from './output-schema';

/** What the teacher fills in to ask for opening questions (hooks) and check-in questions. */
export const questionSetInputSchema = z
  .strictObject({
    unit: z.string().trim().max(200),
    topic: z.string().trim().max(500),
    hooks: z.int().min(0).max(20),
    checkIns: z.int().min(0).max(30),
    notes: z.string().trim().max(2000),
  })
  .refine((input) => input.unit || input.topic, { message: 'Needs a unit or a topic' })
  .refine((input) => input.hooks + input.checkIns > 0, { message: 'Needs at least one question' });
export type QuestionSetInput = z.infer<typeof questionSetInputSchema>;

const INSTRUCTIONS = `Write questions for a high-school biology class: hooks that open a lesson, and check-ins that show what students understand. The teacher reviews them and picks the ones to use.

What the input means
- unit and topic: what the questions are about. One of them may be empty. With only a unit, spread the questions over its main ideas.
- hooks and checkIns: how many of each to write. 0 means leave that list empty.
- notes: anything else they want.

Hooks
- \`question\`: one short question, said aloud or written on the board, about something students have seen, done or wondered about. It makes them want to know, and everybody can offer an idea without having studied the topic. It cannot be settled with yes or no, or by naming a term.
- The biology of the topic really answers it. Do not use a surprising fact that leads nowhere, or one you are not sure is true.
- \`howToUse\`: how to run it in 3 to 5 minutes, such as think alone, then pairs, then a few ideas on the board. It needs nothing that is not in the room. Do not plan a demonstration with chemicals, heat, glass, blades, living things or food.
- \`listenFor\`: two or three things students are likely to say, including a common wrong idea, and how the biology answers the question. Say what to leave open until later in the lesson.
- The hooks differ from each other in the situation and in the idea they lead to.

Check-ins
- Each one takes a minute or two and tests one idea. Students have to use the idea: predict, explain, compare, or find what is wrong. At most a quarter of them only ask for a fact or a term.
- Order them from the basics to the harder ones. Mix open questions and questions with choices, about half and half unless the notes say otherwise.
- \`choices\`: an empty list for an open question. Otherwise 3 or 4 choices with exactly one right. Each wrong choice is something a student with a particular wrong idea would pick, and all are about the same length and style. Leave out letters such as A and B, because the app adds them. No "all of the above" or "none of the above". Vary which place the right one is in.
- \`answer\`: for a question with choices, the right choice copied word for word. For an open question, a full answer in words a good student would use.
- \`explanation\`: why the answer is right and, for the likely wrong answers, which wrong idea each one shows and one thing the teacher can ask next. Name a choice by what it says, not by its place in the list.
- A question stands on its own. If it needs a picture or a graph, describe the situation in words or give the numbers in the question, and say there if they are made up.

For both
- Be exact in the biology. Where a simple version for school differs from the full one, use the school version and do not write anything that has to be unlearned later.
- Do not ask students to tell about their own or their family's health, body, traits, ancestry or beliefs. Ask about made-up people, animals, plants or data.
- Write plain text. No Markdown, HTML or LaTeX, because the app shows it as it is. Write units and symbols as characters: °C, CO₂, →.
- \`title\`: a short name for the set, such as "Questions on osmosis".

In the note, tell the teacher in a sentence or two what level and prior knowledge you assumed, and which questions to look at first.`;

export function questionSetJob(id: string, title: string, input: QuestionSetInput): HandoffJob {
  const parsed = questionSetInputSchema.parse(input);
  const outputSchema = toOutputSchema(questionSetSchema);
  for (const name of ['hooks', 'checkIns'] as const) {
    limitList(outputSchema, name, { min: parsed[name], max: parsed[name] });
  }
  return {
    id,
    type: 'question-set',
    title,
    instructions: INSTRUCTIONS,
    input: parsed,
    attachments: [],
    outputSchema,
    outputRules: [],
  };
}

/** What fits the format but deserves a second look, in words for the teacher. */
export function lookAtQuestions(set: QuestionSet, input: QuestionSetInput): string[] {
  const found: string[] = [];
  if (set.hooks.length !== input.hooks) {
    found.push(`Opening questions: you asked for ${input.hooks}, and there are ${set.hooks.length}.`);
  }
  if (set.checkIns.length !== input.checkIns) {
    found.push(`Check-in questions: you asked for ${input.checkIns}, and there are ${set.checkIns.length}.`);
  }
  set.checkIns.forEach(({ choices, answer }, i) => {
    if (choices.length === 0) return;
    if (!choices.includes(answer)) found.push(`The answer to check-in ${i + 1} is not one of its choices.`);
    if (choices.length === 1 || new Set(choices).size < choices.length) {
      found.push(`The choices of check-in ${i + 1} need fixing.`);
    }
  });
  return found;
}
