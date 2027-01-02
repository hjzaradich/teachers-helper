import type { TodayView } from '../../../shared/contract/today';
import { localDate } from '../../../shared/dates';
import type { Task } from '../../../shared/types';
import { schoolQuestions } from '../../content';
import { listTasks } from '../../repos/tasks';
import type { Db } from '../../vault/db';
import { waitingDrafts } from '../handoff/store';

const TOP = 3;
const PREP_SHOWN = 5;
const DONE_SHOWN = 20;
const BACKUP_OLD_MS = 72 * 3_600_000;

/** Today as it stands now, with what is known about backups. */
export function todayView(db: Db, now: Date, backup: { lastOkAt: string | null; lastError: string | null }): TodayView {
  const view = buildToday(db, { today: localDate(now), now, lastBackupOkAt: backup.lastOkAt });
  // Neither is set until the backup folder has been looked at after an unlock, so there is no warning to give yet.
  return backup.lastOkAt === null && backup.lastError === null ? { ...view, backup: null } : view;
}

/** What Today shows. Every open task is in exactly one of the lists. */
export function buildToday(db: Db, o: { today: string; now: Date; lastBackupOkAt: string | null }): TodayView {
  const tasks = listTasks(db); // by due date with no date last, then as added
  const open = tasks.filter((task) => !task.done);
  const isDue = (task: Task) => task.dueDate !== null && task.dueDate <= o.today;

  const starred = open.filter((task) => task.starred);
  const fill = open.filter((task) => !task.starred && isDue(task)).slice(0, Math.max(0, TOP - starred.length));
  const topThree = [...starred, ...fill];

  const notOnTop = open.filter((task) => !topThree.includes(task));
  const prep = notOnTop.filter((task) => task.source === 'lab-prep').slice(0, PREP_SHOWN);
  const rest = notOnTop.filter((task) => !prep.includes(task));

  return {
    today: o.today,
    topThree,
    due: rest.filter(isDue),
    prep,
    later: rest.filter((task) => !isDue(task)),
    // One finished before the app kept the time sorts last.
    done: tasks
      .filter((task) => task.done)
      .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''))
      .slice(0, DONE_SHOWN),
    checklists: openChecklists(db),
    school: schoolProgress(db),
    drafts: waitingDrafts(db),
    backup:
      o.lastBackupOkAt === null || o.now.getTime() - Date.parse(o.lastBackupOkAt) > BACKUP_OLD_MS
        ? { lastOkAt: o.lastBackupOkAt }
        : null,
  };
}

// count(done_at) counts only the items that are ticked.
function openChecklists(db: Db): TodayView['checklists'] {
  return db.all<TodayView['checklists'][number]>(
    `SELECT checklist.id, checklist.template_id AS templateId, checklist.title, count(item.done_at) AS done, count(*) AS total
       FROM checklist JOIN checklist_item AS item ON item.checklist_id = checklist.id
      WHERE checklist.closed_at IS NULL
      GROUP BY checklist.id HAVING count(item.done_at) < count(*)
      ORDER BY checklist.started_on, checklist.rowid`,
  );
}

function schoolProgress(db: Db): TodayView['school'] {
  const answered = new Set(
    db
      .all<{ key: string; answer: string }>('SELECT key, answer FROM school_answer')
      .filter(({ answer }) => answer.trim() !== '')
      .map(({ key }) => key),
  );
  return { answered: schoolQuestions.filter(({ key }) => answered.has(key)).length, total: schoolQuestions.length };
}
