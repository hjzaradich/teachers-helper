import { z } from 'zod';
import { rubricInputSchema } from '../../../shared/grading/rubric';
import { rubricEditSchema } from '../../../shared/grading/rubric-draft';
import { handle } from '../../ipc/register';
import type { FeatureContext } from '../context';
import {
  acceptComment,
  commentFromUse,
  commentInputSchema,
  deleteComment,
  fromUseSchema,
  listComments,
  saveComment,
} from './comments';
import { dropEdit, getEdit, keepEdit } from './edits';
import { acceptRubric, deleteRubric, getRubric, listRubrics, saveRubric } from './rubrics';

const UNLOCKED = { requiresUnlocked: true };
// With a criterion or level go its scores, and the place of a comment on it.
const RUBRIC_TABLES = ['rubric', 'criterion', 'level', 'criterion_score', 'comment_use', 'draft'];

const byId = z.strictObject({ id: z.string() });
/** Null is a new rubric. */
const editOf = z.strictObject({ id: z.string().nullable() });

/** Called once, at start-up. */
export function registerGrading({ vault, clock }: FeatureContext): void {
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
}
