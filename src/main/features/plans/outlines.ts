import type { Plan } from '../../../shared/contract/plans';
import { lessonOutlineSchema, type LessonOutline } from '../../../shared/draft-formats';
import { lessonOutlineInputSchema } from '../../handoff/lesson-outline';
import type { Db } from '../../vault/db';
import { firstMissing } from './missing';
import { addPlan, getPlan, type PlanKind } from './saved-plans';

/** In the words of the outline's editor. */
export const missingInOutline = (content: unknown): string | null =>
  firstMissing(lessonOutlineSchema, content, {
    whole: 'The outline',
    rows: { days: 'day', segments: 'part', checkIns: 'check-in', objectives: 'goal' },
    needs: {
      title: 'a title',
      topic: 'a topic',
      summary: 'a summary',
      objectives: 'at least one goal',
      'objectives[]': 'text',
      days: 'at least one day',
      segments: 'at least one part',
      minutes: 'its minutes, as a whole number from 1 to 300',
      kind: 'a kind',
      teacherDoes: 'text under “You do”',
      studentsDo: 'text under “Students do”',
      uses: 'a list under “Needed”',
      'uses[]': 'text under “Needed”',
      checkIns: 'a list of check-ins',
      question: 'a question',
      answer: 'an answer',
      misconception: 'text under “What it brings out”',
    },
    many: { objectives: 'goals', days: 'days', segments: 'parts', uses: 'things under “Needed”', checkIns: 'check-ins' },
    otherwise: 'Something in this outline is missing or too long.',
  });

export const OUTLINES: PlanKind<LessonOutline> = {
  table: 'lesson_outline',
  key: 'outline',
  gone: 'That outline is no longer there.',
  schema: lessonOutlineSchema,
  missing: missingInOutline,
};

/** `input` is what was sent to Claude. It says how long her class is. Gives the id of the outline. */
export function addOutline(
  db: Db,
  { unitId, content, input }: { unitId: string | null; content: LessonOutline; input: unknown },
  now: Date,
): string {
  const id = addPlan(db, OUTLINES, { unitId, content }, now);
  const minutes = lessonOutlineInputSchema.safeParse(input).data?.classMinutes ?? null;
  db.run('UPDATE lesson_outline SET class_minutes = ? WHERE id = ?', [minutes, id]);
  return id;
}

export function getOutline(db: Db, id: string): Plan<LessonOutline> & { classMinutes: number | null } {
  const plan = getPlan<LessonOutline>(db, OUTLINES, id);
  const row = db.get<{ minutes: number | null }>('SELECT class_minutes AS minutes FROM lesson_outline WHERE id = ?', [id]);
  return { ...plan, classMinutes: row?.minutes ?? null };
}
