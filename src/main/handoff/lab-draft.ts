import { z } from 'zod';
import { labContentSchema } from '../../shared/content-formats';
import type { HandoffJob, OutputRule } from './formats';
import { toOutputSchema } from './output-schema';

/** What the teacher fills in to ask for a lab. */
export const labDraftInputSchema = z.strictObject({
  unit: z.string().trim().min(1).max(200),
  idea: z.string().trim().min(1).max(2000),
  classMinutes: z.int().min(10).max(300),
  periods: z.int().min(1).max(20),
  groupsPerSection: z.int().min(1).max(30),
  studentsPerGroup: z.int().min(1).max(10),
  /** What she has. Empty means she did not say. */
  equipment: z.array(z.string().trim().min(1).max(200)).max(100),
  /** In US dollars, or null if she did not say. */
  budgetPerGroup: z.number().min(0).max(1000).nullable(),
  notes: z.string().trim().max(2000),
});
export type LabDraftInput = z.infer<typeof labDraftInputSchema>;

const INSTRUCTIONS = `Write one complete lab for a high-school biology class. The teacher will review it, try it out and do their own safety check before students see it. Write it so that they could run it from your text alone.

What the input means
- unit and idea: what the lab is about. Keep to the idea. Use the unit's name for \`topic\` unless a more exact topic fits.
- classMinutes and periods: the lab, with set-up and clean-up, has to fit this many class periods of this many minutes. Use \`periods\` for both \`min\` and \`max\` in the output unless a shorter version really works.
- groupsPerSection and studentsPerGroup: for planning only. Do not multiply amounts by the number of groups.
- equipment: what the teacher has. Use only these things, plus ordinary classroom and grocery-store items. An empty list means they did not say, so choose common school equipment. If the lab needs something that is not listed, name it in your note. Protective gear is the exception: always put the goggles, gloves and aprons the lab needs in \`equipment\`, even if they are not on the list.
- budgetPerGroup: the most one group should use up, in US dollars. null means they did not say.
- notes: anything else they want.

How to fill in the output
- Write plain text. No Markdown, HTML or LaTeX, because the app shows it as it is. Write units and symbols as characters: °C, mL, %, CO₂.
- \`materials\` are used up and \`equipment\` is used again. Give the amount for one group (\`per\`: "group") unless one batch serves a whole class ("section") or the whole lab ("run"). The app does the scaling and adds spare.
- The teacher shops from \`materials\`, so list what they buy or take from the shelf, with its strength in the name. If they mix something from it, such as a yeast suspension, list what goes in, say how to mix it in \`prepSteps\`, and say in the note how much of the mixture one group gets.
- If groups share a piece of equipment, \`perGroup\` is a fraction: one for all 8 groups is 0.125. Say so in its note.
- \`sds\` is true for every chemical, including household ones such as peroxide, bleach, alcohol and dish soap.
- Every material and piece of equipment that a procedure uses is listed, and everything listed is used. Check the amounts against the steps: if three tubes get 10 mL each, one group needs at least 30 mL.
- \`procedures.full\`: complete numbered steps for students. Leave the numbers out, because the app adds them. One action or two in each step, with exact amounts, times and temperatures, and a clean-up step at the end.
- \`procedures.questionOnly\`: the same question, and the students plan the steps. The \`intro\` gives the question, what is available and the limits they work in. Leave \`steps\` empty, or give only steps that are needed for safety or that everybody must do the same way.
- \`procedures.studentDesigned\`: students choose their own question within the topic. The \`intro\` says what they can vary, what their plan must include, and that the teacher approves the plan before they start. \`steps\` as above.
- \`dataTables\` go with the full procedure. Fill in the row labels and leave cells that students measure as "". Every row has one cell for each column.
- \`analysisQuestions\` go from reading the data to explaining it with biology. Give a model answer to each. Include one on sources of error.
- \`teacherNotes\`: the biology in brief, what results to expect, timing within the period, what commonly goes wrong, and disposal. Separate paragraphs with a blank line.
- \`hazards\`: every real hazard in the materials, equipment and steps, including heat, glass, sharps, slips, allergies and waste, not only the obvious one. \`precaution\` is printed for students, so write it to them as something to do. Cover what students might try at the two open levels too. Never say that a hazard is covered when you are not sure. Put the doubt in your note.
- \`prepSteps\`: what the teacher does beforehand, in order, including buying supplies, a trial run and mixing solutions. \`daysBefore\` counts calendar days before the lab, and 0 is the day itself. Say in the text if something does not keep. The app does not scale this text, so each mixing step says how much it makes and how many groups that serves.
- \`costPerGroup\`: your estimate of what one group uses up, or null if you cannot tell.
- Keep to what is safe for a school:
  - Nothing is eaten or drunk in the lab.
  - No human blood or other body fluids. Grow only known harmless microbes from a school supplier, and say how to dispose of them.
  - Use the weakest solution that works, such as 3% hydrogen peroxide. Students never handle concentrated acids, bases or peroxide.
  - Nothing that makes gas is ever closed or sealed.
  - No open flame near alcohol or anything else that burns easily. No mercury thermometers.
  - Students handle water no hotter than 50 °C. Only the teacher handles anything hotter.
- If the idea depends on something this rules out, write the nearest safe lab and say so in your note.
- Do not say that the lab has been tested, verified or approved.

In the note, tell the teacher in a short paragraph what you assumed, what they need that was not on their list, and what to look at first when they review it.`;

const OUTPUT_RULES: OutputRule[] = [
  { kind: 'at-most', path: 'periods', low: 'min', high: 'max' },
  { kind: 'cell-per-column', path: 'dataTables[]', rows: 'rows', columns: 'columns' },
];

function outputSchema(): HandoffJob['outputSchema'] {
  const schema = toOutputSchema(labContentSchema) as z.core.JSONSchema.JSONSchema;
  // A rule of labContentSchema that the conversion leaves out.
  const full = (schema.properties?.procedures as z.core.JSONSchema.JSONSchema).properties?.full;
  const steps = (full as z.core.JSONSchema.JSONSchema).properties?.steps;
  (steps as z.core.JSONSchema.JSONSchema).minItems = 1;
  return schema as HandoffJob['outputSchema'];
}

export function labDraftJob(id: string, title: string, input: LabDraftInput): HandoffJob {
  return {
    id,
    type: 'lab-draft',
    title,
    instructions: INSTRUCTIONS,
    input: labDraftInputSchema.parse(input),
    attachments: [],
    outputSchema: outputSchema(),
    outputRules: OUTPUT_RULES,
  };
}
