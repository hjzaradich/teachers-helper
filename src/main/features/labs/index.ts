import { z } from 'zod';
import { localDate } from '../../../shared/dates';
import { labRecordSchema } from '../../../shared/lab-record';
import { labEditSchema } from '../../../shared/labs/edit';
import { runSizeSchema } from '../../../shared/labs/scale';
import { SAFETY_STEPS } from '../../../shared/labs/words';
import { safetySteps, starterLabs } from '../../content';
import { handle } from '../../ipc/register';
import type { PrintDoc } from '../../printing/printer';
import type { Db } from '../../vault/db';
import type { FeatureContext } from '../context';
import { handout, prepSheet, teacherNotes } from './documents';
import { dropEdit, getEdit, keepEdit } from './edits';
import { listEquipment, setOwned } from './equipment';
import { deleteLab, getLab, listLabs, saveLab, seedLabs, setLabVerified, unseeded } from './labs';
import { deleteRun, getRun, moveRun, planRun } from './runs';
import { assertPrintable, confirmSafety } from './safety';

const UNLOCKED = { requiresUnlocked: true };
// A run has its prep tasks.
const RUN_TABLES = ['lab_run', 'task'];

/** Null is a new lab. */
const editOf = z.strictObject({ id: z.string().nullable() });

const to = z.enum(['printer', 'file']);
const printSchema = z.discriminatedUnion('what', [
  z.strictObject({
    labId: z.string(),
    what: z.literal('handout'),
    level: z.enum(['full', 'questionOnly', 'studentDesigned']),
    to,
  }),
  z.strictObject({ labId: z.string(), what: z.literal('notes'), to }),
  z.strictObject({ runId: z.string(), what: z.literal('prep-sheet'), to }),
]);

/** Called once, at start-up. */
export function registerLabs({ vault, clock, printer, onDay }: FeatureContext): void {
  onDay(() => {
    if (vault.read((db) => unseeded(db, starterLabs)).length === 0) return;
    vault.write((db) => seedLabs(db, starterLabs, clock.now()), ['lab']);
  });

  handle('labs:list', z.void(), () => vault.read(listLabs), UNLOCKED);
  handle('labs:get', z.strictObject({ id: z.string() }), ({ id }) => vault.read((db) => getLab(db, id)), UNLOCKED);
  handle(
    'labs:save',
    z.strictObject({ id: z.string().nullable(), content: labRecordSchema, unitId: z.string().nullable() }),
    // Tasks show the title of the lab they are about.
    (input) =>
      vault.write(
        (db) => {
          const saved = saveLab(db, input, clock.now());
          dropEdit(db, input.id);
          return saved;
        },
        ['lab', 'lab_safety', 'task', 'draft'],
      ),
    UNLOCKED,
  );
  handle('labs:getEdit', editOf, ({ id }) => vault.read((db) => getEdit(db, id)), UNLOCKED);
  handle(
    'labs:keepEdit',
    editOf.extend({ edit: labEditSchema }),
    // Only 'draft', or the screens would read the lab again for every second of typing.
    ({ id, edit }) => vault.write((db) => keepEdit(db, id, edit, clock.now()), ['draft']),
    UNLOCKED,
  );
  handle('labs:dropEdit', editOf, ({ id }) => vault.write((db) => dropEdit(db, id), ['draft']), UNLOCKED);
  handle(
    'labs:setVerified',
    z.strictObject({ id: z.string(), verified: z.boolean() }),
    ({ id, verified }) => vault.write((db) => setLabVerified(db, id, verified, clock.now()), ['lab']),
    UNLOCKED,
  );
  handle('labs:safetySteps', z.void(), () => safetySteps, UNLOCKED);
  handle(
    'labs:confirmSafety',
    z.strictObject({ id: z.string(), step: z.enum(SAFETY_STEPS), confirmed: z.boolean() }),
    ({ id, step, confirmed }) => vault.write((db) => confirmSafety(db, id, step, confirmed, clock.now()), ['lab_safety']),
    UNLOCKED,
  );
  handle(
    'labs:delete',
    z.strictObject({ id: z.string() }),
    ({ id }) => vault.write((db) => deleteLab(db, id), ['lab', 'lab_safety', 'lab_run', 'task', 'draft']),
    UNLOCKED,
  );

  handle(
    'labs:planRun',
    runSizeSchema.extend({ labId: z.string(), date: z.string() }),
    (input) => {
      const now = clock.now();
      return vault.write((db) => planRun(db, input, localDate(now), now), RUN_TABLES);
    },
    UNLOCKED,
  );
  handle(
    'labs:moveRun',
    z.strictObject({ runId: z.string(), date: z.string() }),
    ({ runId, date }) => vault.write((db) => moveRun(db, runId, date, localDate(clock.now())), RUN_TABLES),
    UNLOCKED,
  );
  handle(
    'labs:deleteRun',
    z.strictObject({ runId: z.string() }),
    ({ runId }) => vault.write((db) => deleteRun(db, runId), RUN_TABLES),
    UNLOCKED,
  );

  handle('labs:equipment', z.void(), () => vault.read(listEquipment), UNLOCKED);
  handle(
    'labs:setOwned',
    // As long as a name in a lab can be.
    z.strictObject({ name: z.string().trim().min(1).max(200), owned: z.boolean() }),
    (input) => vault.write((db) => setOwned(db, input), ['owned_equipment']),
    UNLOCKED,
  );

  handle(
    'labs:print',
    printSchema,
    (request) => printer.output(vault.read((db) => documentFor(db, request)), request.to),
    UNLOCKED,
  );
}

/** Checks the lab and builds the page from it in one read, so that nothing can change in between. */
function documentFor(db: Db, request: z.infer<typeof printSchema>): PrintDoc {
  // The notes are not for students, and she needs them for the trial run.
  if (request.what === 'notes') return teacherNotes(getLab(db, request.labId));
  if (request.what === 'handout') {
    const lab = getLab(db, request.labId);
    assertPrintable(lab);
    return handout(lab.content, request.level);
  }
  const { lab, run } = getRun(db, request.runId);
  assertPrintable(lab);
  return prepSheet(lab.content, run);
}
