import { z } from 'zod';
import { handle } from '../../ipc/register';
import type { FeatureContext } from '../context';
import { outlineDoc, questionsDoc } from './documents';
import { getOutline, OUTLINES } from './outlines';
import { QUESTIONS } from './questions';
import { deletePlan, getPlan, listPlans, savePlan } from './saved-plans';

const UNLOCKED = { requiresUnlocked: true };

const planSchema = z.strictObject({ id: z.string().min(1).max(100) });
const unitId = z.string().min(1).max(100).nullable();
const to = z.enum(['printer', 'file']);

const saveSchema = planSchema.extend({ unitId, content: z.json() });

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
  handle('questions:save', saveSchema, (input) => savePlan(vault, QUESTIONS, input, clock.now()), UNLOCKED);
  handle(
    'questions:delete',
    planSchema,
    ({ id }) => vault.write((db) => deletePlan(db, QUESTIONS, id), [QUESTIONS.table, 'draft']),
    UNLOCKED,
  );
  handle(
    'questions:print',
    planSchema.extend({ answers: z.boolean(), to }),
    ({ id, answers, to: where }) =>
      printer.output(vault.read((db) => questionsDoc(getPlan(db, QUESTIONS, id).content, { answers })), where),
    UNLOCKED,
  );
}
