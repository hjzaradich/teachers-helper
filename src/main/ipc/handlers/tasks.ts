import { z } from 'zod';
import { setFormDraft } from '../../features/people/form-drafts';
import { addTask, deleteTask, listTasks, setTaskDone, setTaskStarred, updateTask } from '../../repos/tasks';
import type { Clock } from '../../vault/snapshots';
import type { Vault } from '../../vault/vault';
import { handle } from '../register';

const TABLES = ['task'];
const UNLOCKED = { requiresUnlocked: true };

// What a window may set. Where a task came from is for the app alone to say.
const FIELDS = {
  dueDate: z.string().nullable().optional(),
  notes: z.string().optional(),
  link: z.strictObject({ kind: z.enum(['unit', 'lab', 'student']), id: z.string() }).nullable().optional(),
};

export function registerTaskHandlers(vault: Vault, clock: Clock): void {
  handle('tasks:list', z.void(), () => vault.read(listTasks), UNLOCKED);
  handle(
    'tasks:add',
    z.strictObject({ title: z.string(), ...FIELDS }),
    (input) => {
      // A task about a student comes from the form on their page, which keeps what is typed in it.
      const studentId = input.link?.kind === 'student' ? input.link.id : null;
      return vault.write(
        (db) => {
          const added = addTask(db, input, clock.now());
          // In the same step, so that the task is never there with its draft.
          if (studentId !== null) setFormDraft(db, { form: 'task', studentId, fields: null }, clock.now());
          return added;
        },
        studentId === null ? TABLES : [...TABLES, 'draft'],
      );
    },
    UNLOCKED,
  );
  handle(
    'tasks:update',
    z.strictObject({ id: z.string(), title: z.string().optional(), ...FIELDS }),
    ({ id, ...patch }) => vault.write((db) => updateTask(db, id, patch), TABLES),
    UNLOCKED,
  );
  handle(
    'tasks:setStarred',
    z.strictObject({ id: z.string(), starred: z.boolean() }),
    ({ id, starred }) => vault.write((db) => setTaskStarred(db, id, starred), TABLES),
    UNLOCKED,
  );
  handle(
    'tasks:setDone',
    z.strictObject({ id: z.string(), done: z.boolean() }),
    ({ id, done }) => vault.write((db) => setTaskDone(db, id, done, clock.now()), TABLES),
    UNLOCKED,
  );
  handle(
    'tasks:delete',
    z.strictObject({ id: z.string() }),
    ({ id }) => vault.write((db) => deleteTask(db, id), TABLES),
    UNLOCKED,
  );
}
