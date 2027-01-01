import { app } from 'electron';
import { z } from 'zod';
import { repeatRuleSchema, SCHOOL_QUESTION_KEYS } from '../../../shared/content-formats';
import { localDate } from '../../../shared/dates';
import { starterChecklists } from '../../content';
import { broadcast, handle } from '../../ipc/register';
import type { FeatureContext } from '../context';
import {
  deleteTemplate,
  history,
  listChecklists,
  makeTask,
  saveTemplate,
  setActive,
  setItemDone,
  startDueChecklists,
  startNow,
  startOfDay,
} from './checklists';
import { dataSummary } from './data-summary';
import { registerReminders } from './reminders';
import { getSchoolAnswers, setSchoolAnswer } from './school';
import { getSchoolDates, setSchoolDates } from './school-dates';
import { todayView } from './today';

const UNLOCKED = { requiresUnlocked: true };
// What the announcements below name. The lengths she is told about are checked where they are saved.
const LISTS = ['checklist', 'checklist_template'];
const idSchema = z.string().min(1).max(100);
const textSchema = z.string().max(100_000);
const dateSchema = z.string().max(10).nullable();

// Called once, at start-up.
export function registerToday(context: FeatureContext): void {
  const { vault, clock, backups, printer, onDay } = context;
  handle(
    'today:get',
    z.void(),
    () => {
      const now = clock.now();
      return vault.read((db) => todayView(db, now, backups.status()));
    },
    UNLOCKED,
  );
  // Only a real change is written, so that an unlock alone is not one.
  onDay(() => {
    const work = startOfDay(clock.now(), starterChecklists);
    try {
      if (vault.read(work.needed)) vault.write(work.run, LISTS);
    } finally {
      // What is due changes with the date, though nothing in the data may, or the write failed.
      broadcast('data:changed', { tables: ['day'] });
    }
  });
  registerChecklists(vault, clock);
  registerSchool(vault, clock);
  registerReminders(context);
  // It holds nothing from the vault, so there is nothing to read before the print window.
  handle(
    'dataSummary:print',
    z.strictObject({ to: z.enum(['printer', 'file']) }),
    ({ to }) => printer.output(dataSummary({ version: app.getVersion(), date: localDate(clock.now()) }), to),
    UNLOCKED,
  );
}

function registerSchool(vault: FeatureContext['vault'], clock: FeatureContext['clock']): void {
  handle('school:get', z.void(), () => vault.read(getSchoolAnswers), UNLOCKED);
  handle(
    'school:setAnswer',
    // No length limit here: one that is too long must be told so in words, which saving does.
    z.strictObject({ key: z.enum(SCHOOL_QUESTION_KEYS), answer: z.string() }),
    ({ key, answer }) => vault.write((db) => setSchoolAnswer(db, key, answer, clock.now()), ['school_answer']),
    UNLOCKED,
  );
}

function registerChecklists(vault: FeatureContext['vault'], clock: FeatureContext['clock']): void {
  const today = () => localDate(clock.now());

  handle('checklists:get', z.void(), () => vault.read((db) => listChecklists(db, today())), UNLOCKED);
  handle(
    'checklists:history',
    z.strictObject({ templateId: idSchema }),
    ({ templateId }) => vault.read((db) => history(db, templateId)),
    UNLOCKED,
  );
  handle(
    'checklists:saveTemplate',
    z.strictObject({
      id: idSchema.nullable(),
      title: textSchema,
      repeat: repeatRuleSchema,
      items: z.array(textSchema).max(1000),
    }),
    (input) => ({ id: vault.write((db) => saveTemplate(db, input, clock.now()), LISTS) }),
    UNLOCKED,
  );
  handle(
    'checklists:deleteTemplate',
    z.strictObject({ id: idSchema }),
    ({ id }) => vault.write((db) => deleteTemplate(db, id, clock.now()), LISTS),
    UNLOCKED,
  );
  handle(
    'checklists:setActive',
    z.strictObject({ id: idSchema, active: z.boolean() }),
    ({ id, active }) => vault.write((db) => setActive(db, id, active, today(), clock.now()), LISTS),
    UNLOCKED,
  );
  handle(
    'checklists:startNow',
    z.strictObject({ templateId: idSchema }),
    ({ templateId }) => vault.write((db) => startNow(db, templateId, today(), clock.now()), LISTS),
    UNLOCKED,
  );
  handle(
    'checklists:setItemDone',
    z.strictObject({ itemId: idSchema, done: z.boolean() }),
    ({ itemId, done }) => vault.write((db) => setItemDone(db, itemId, done, clock.now()), ['checklist']),
    UNLOCKED,
  );
  handle(
    'checklists:makeTask',
    z.strictObject({ itemId: idSchema, dueDate: dateSchema }),
    ({ itemId, dueDate }) => vault.write((db) => makeTask(db, itemId, dueDate, clock.now()), ['task']),
    UNLOCKED,
  );
  handle('schoolDates:get', z.void(), () => vault.read(getSchoolDates), UNLOCKED);
  handle(
    'schoolDates:set',
    z.strictObject({ firstDay: dateSchema, lastDay: dateSchema, gradingPeriods: z.array(z.string().max(10)).max(20) }),
    // Dates can make a checklist due, so that is announced too.
    (dates) =>
      vault.write(
        (db) => {
          setSchoolDates(db, dates);
          startDueChecklists(db, today(), clock.now());
        },
        ['school_date', ...LISTS],
      ),
    UNLOCKED,
  );
}
