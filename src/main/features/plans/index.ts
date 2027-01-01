import { z } from 'zod';
import { questionSetSchema, type QuestionSet } from '../../../shared/draft-formats';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { FeatureContext } from '../context';
import { outlineDoc } from './documents';
import { firstMissing } from './missing';
import { getOutline, OUTLINES } from './outlines';
import { deletePlan, getPlan, listPlans, savePlan, type PlanKind } from './saved-plans';

const UNLOCKED = { requiresUnlocked: true };

const planSchema = z.strictObject({ id: z.string().min(1).max(100) });
const unitId = z.string().min(1).max(100).nullable();
const to = z.enum(['printer', 'file']);

const saveSchema = planSchema.extend({ unitId, content: z.json() });

const QUESTIONS: PlanKind<QuestionSet> = {
  table: 'question_set',
  key: 'questions',
  gone: 'That question set is no longer there.',
  schema: questionSetSchema,
  // Without the names of its places yet, so the sentence is a general one.
  missing: (content) =>
    firstMissing(questionSetSchema, content, {
      whole: 'The question set',
      rows: {},
      needs: {},
      many: {},
      otherwise: 'Something in this question set is missing or too long.',
    }),
};

/** Called once, at start-up. */
export function registerPlans({ vault, clock, printer }: FeatureContext): void {
  handle('outlines:list', z.void(), () => vault.read((db) => listPlans(db, OUTLINES)), UNLOCKED);
  handle('outlines:get', planSchema, ({ id }) => vault.read((db) => getOutline(db, id)), UNLOCKED);
  handle('outlines:save', saveSchema, (input) => savePlan(vault, OUTLINES, input, clock.now()), UNLOCKED);
  handle(
    'outlines:delete',
    planSchema,
    ({ id }) => vault.write((db) => deletePlan(db, OUTLINES, id), [OUTLINES.table, 'draft']),
    UNLOCKED,
  );
  handle(
    'outlines:print',
    planSchema.extend({ to }),
    (input) => printer.output(vault.read((db) => outlineDoc(getOutline(db, input.id).content)), input.to),
    UNLOCKED,
  );

  handle('questions:list', z.void(), () => vault.read((db) => listPlans(db, QUESTIONS)), UNLOCKED);
  handle('questions:get', planSchema, ({ id }) => vault.read((db) => getPlan(db, QUESTIONS, id)), UNLOCKED);
  // Nothing stands behind these yet. What they take is checked all the same.
  handle('questions:save', saveSchema, notReady, UNLOCKED);
  handle('questions:delete', planSchema, notReady, UNLOCKED);
  handle('questions:print', planSchema.extend({ answers: z.boolean(), to }), notReady, UNLOCKED);
}

function notReady(): never {
  throw new PlainError('This is not ready yet.');
}
