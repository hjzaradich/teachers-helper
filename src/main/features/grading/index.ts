import { z } from 'zod';
import { rubricInputSchema } from '../../../shared/grading/rubric';
import { rubricEditSchema } from '../../../shared/grading/rubric-draft';
import { handle } from '../../ipc/register';
import type { FeatureContext } from '../context';
import { createAssignment, createSchema, deleteAssignment, listAssignments, updateAssignment, updateSchema } from './assignments';
import {
  acceptComment,
  commentFromUse,
  commentInputSchema,
  deleteComment,
  fromUseSchema,
  listComments,
  saveComment,
} from './comments';
import { cameUp } from './came-up';
import { dropEdit, getEdit, keepEdit } from './edits';
import { acceptRubric, deleteRubric, getRubric, listRubrics, saveRubric } from './rubrics';
import { deleteComment as deleteUse, saveComment as saveUse, saveCommentSchema, finalSheet, scoreSheet, setFinal, setLate, setLevel, setStatus } from './scores';
import { scoresCsv } from './scores-csv';
import { slips } from './slips';

const UNLOCKED = { requiresUnlocked: true };
// With a criterion or level go its scores, and the place of a comment on it.
const RUBRIC_TABLES = ['rubric', 'criterion', 'level', 'criterion_score', 'comment_use', 'draft'];

// An assignment comes with a rubric, and takes it and every score with it.
const ASSIGNMENT_TABLES = ['assignment', 'assignment_class', 'rubric', 'criterion', 'level', 'score', 'criterion_score', 'comment_use', 'sample', 'draft'];
const SCORE_TABLES = ['score', 'criterion_score'];

const ofStudent = z.strictObject({ assignmentId: z.string(), studentId: z.string() });

const ofClass = z.strictObject({ assignmentId: z.string(), classId: z.string() });

const byId = z.strictObject({ id: z.string() });
/** Null is a new rubric. */
const editOf = z.strictObject({ id: z.string().nullable() });

/** Called once, at start-up. */
export function registerGrading({ vault, clock, printer }: FeatureContext): void {
  handle('rubrics:list', z.void(), () => vault.read(listRubrics), UNLOCKED);
  handle('rubrics:get', byId, ({ id }) => vault.read((db) => getRubric(db, id)), UNLOCKED);
  handle(
    'rubrics:save',
    rubricInputSchema,
    (input) =>
      vault.write((db) => {
        const saved = saveRubric(db, input, clock.now());
        // A new one also comes from Duplicate, which must leave what she is writing. The editor drops that itself.
        if (input.id !== null) dropEdit(db, input.id);
        return saved;
      }, RUBRIC_TABLES),
    UNLOCKED,
  );
  handle('rubrics:accept', byId, ({ id }) => vault.write((db) => acceptRubric(db, id, clock.now()), ['rubric']), UNLOCKED);
  handle('rubrics:delete', byId, ({ id }) => vault.write((db) => deleteRubric(db, id), RUBRIC_TABLES), UNLOCKED);

  handle('rubrics:getEdit', editOf, ({ id }) => vault.read((db) => getEdit(db, id)), UNLOCKED);
  handle(
    'rubrics:keepEdit',
    editOf.extend({ edit: rubricEditSchema }),
    // Only 'draft', or the screens would read the rubric again for every second of typing.
    ({ id, edit }) => vault.write((db) => keepEdit(db, id, edit, clock.now()), ['draft']),
    UNLOCKED,
  );
  handle('rubrics:dropEdit', editOf, ({ id }) => vault.write((db) => dropEdit(db, id), ['draft']), UNLOCKED);

  handle('comments:list', z.void(), () => vault.read(listComments), UNLOCKED);
  handle(
    'comments:save',
    commentInputSchema,
    (input) => vault.write((db) => saveComment(db, input, clock.now()), ['comment']),
    UNLOCKED,
  );
  // A comment that was given loses only its link to the entry.
  handle(
    'comments:delete',
    byId,
    ({ id }) => vault.write((db) => deleteComment(db, id), ['comment', 'comment_use']),
    UNLOCKED,
  );
  handle('comments:accept', byId, ({ id }) => vault.write((db) => acceptComment(db, id), ['comment']), UNLOCKED);
  handle(
    'comments:fromUse',
    fromUseSchema,
    (input) => vault.write((db) => commentFromUse(db, input, clock.now()), ['comment', 'comment_use']),
    UNLOCKED,
  );

  handle('assignments:list', z.void(), () => vault.read(listAssignments), UNLOCKED);
  handle(
    'assignments:create',
    createSchema,
    (input) => vault.write((db) => createAssignment(db, input, clock.now()), ASSIGNMENT_TABLES),
    UNLOCKED,
  );
  handle(
    'assignments:update',
    updateSchema,
    (input) => vault.write((db) => updateAssignment(db, input), ASSIGNMENT_TABLES),
    UNLOCKED,
  );
  handle('assignments:delete', byId, ({ id }) => vault.write((db) => deleteAssignment(db, id), ASSIGNMENT_TABLES), UNLOCKED);

  handle(
    'scores:get',
    ofClass,
    ({ assignmentId, classId }) => vault.read((db) => scoreSheet(db, assignmentId, classId)),
    UNLOCKED,
  );
  handle(
    'scores:setLevel',
    ofStudent.extend({ criterionId: z.string(), levelId: z.string().nullable() }),
    (r) => vault.write((db) => setLevel(db, r.assignmentId, r.studentId, r.criterionId, r.levelId, clock.now()), SCORE_TABLES),
    UNLOCKED,
  );
  handle(
    'scores:setStatus',
    ofStudent.extend({ status: z.enum(['open', 'missing', 'excused']) }),
    (r) => vault.write((db) => setStatus(db, r.assignmentId, r.studentId, r.status, clock.now()), SCORE_TABLES),
    UNLOCKED,
  );
  handle(
    'scores:setLate',
    ofStudent.extend({ late: z.boolean() }),
    (r) => vault.write((db) => setLate(db, r.assignmentId, r.studentId, r.late, clock.now()), SCORE_TABLES),
    UNLOCKED,
  );
  handle(
    'scores:setFinal',
    z.strictObject({ assignmentId: z.string(), classId: z.string(), final: z.boolean() }),
    (r) => vault.write((db) => setFinal(db, r.assignmentId, r.classId, r.final, clock.now()), ['assignment_class']),
    UNLOCKED,
  );
  handle(
    'scores:saveComment',
    saveCommentSchema,
    (input) => vault.write((db) => saveUse(db, input, clock.now()), ['comment_use']),
    UNLOCKED,
  );
  handle('scores:deleteComment', byId, ({ id }) => vault.write((db) => deleteUse(db, id), ['comment_use']), UNLOCKED);

  handle(
    'scores:cameUp',
    ofClass,
    ({ assignmentId, classId }) => vault.read((db) => cameUp(db, assignmentId, classId)),
    UNLOCKED,
  );
  // The document is built in the read, and printed or saved outside it, so that a lock does not wait.
  handle(
    'scores:printSlips',
    ofClass.extend({ to: z.enum(['printer', 'file']) }),
    (r) => printer.output(vault.read((db) => slips(finalSheet(db, r.assignmentId, r.classId))), r.to),
    UNLOCKED,
  );
  handle(
    'scores:exportCsv',
    ofClass,
    ({ assignmentId, classId }) => {
      const { title, csv } = vault.read((db) => {
        const sheet = finalSheet(db, assignmentId, classId);
        return { title: `${sheet.title} - ${sheet.className} - scores`, csv: scoresCsv(sheet) };
      });
      return printer.saveFile({ title, extension: 'csv', kind: 'scores file', bytes: Buffer.from(csv) });
    },
    UNLOCKED,
  );
}
