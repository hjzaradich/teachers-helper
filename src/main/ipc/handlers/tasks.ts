import { z } from 'zod';
import { addTask, deleteTask, listTasks, setTaskDone } from '../../repos/tasks';
import type { Vault } from '../../vault/vault';
import { handle } from '../register';

const TABLES = ['task'];
const UNLOCKED = { requiresUnlocked: true };

export function registerTaskHandlers(vault: Vault): void {
  handle('tasks:list', z.void(), () => vault.read(listTasks), UNLOCKED);
  handle(
    'tasks:add',
    z.strictObject({ title: z.string(), dueDate: z.string().nullish() }),
    (input) => vault.write((db) => addTask(db, input, new Date()), TABLES),
    UNLOCKED,
  );
  handle(
    'tasks:setDone',
    z.strictObject({ id: z.string(), done: z.boolean() }),
    ({ id, done }) => vault.write((db) => setTaskDone(db, id, done), TABLES),
    UNLOCKED,
  );
  handle(
    'tasks:delete',
    z.strictObject({ id: z.string() }),
    ({ id }) => vault.write((db) => deleteTask(db, id), TABLES),
    UNLOCKED,
  );
}
