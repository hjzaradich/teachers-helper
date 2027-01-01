// Templates of checklists, and the checklists that are started from them.
import { randomUUID } from 'node:crypto';
import type { Checklist, ChecklistTemplate, SchoolDates } from '../../../shared/contract/today';
import { starterChecklistSchema, type RepeatRule, type StarterChecklist } from '../../../shared/content-formats';
import { addDays, localDate } from '../../../shared/dates';
import { latestStart, nextStart } from '../../../shared/today/repeat';
import type { Task } from '../../../shared/types';
import { PlainError } from '../../plain-error';
import { addTask } from '../../repos/tasks';
import type { Db } from '../../vault/db';
import { getSchoolDates } from './school-dates';

/**
 * A start this soon after the newest one is the same one: begun a little early, or with its school date
 * corrected. A new one would take the ticks out of use.
 */
const SAME_START_DAYS: Record<RepeatRule['kind'], number> = {
  manual: 0, // never starts by itself
  weekly: 3,
  monthly: 7,
  'grading-period': 21,
  'year-start': 180,
  'year-end': 180,
};

interface TemplateRow {
  id: string;
  title: string;
  repeat: string;
  draft: number;
  active_since: string | null;
}

/** The templates as they were added, and the checklists that are in use. */
export function listChecklists(db: Db, today: string): { templates: ChecklistTemplate[]; open: Checklist[] } {
  const dates = getSchoolDates(db);
  const open = readChecklists(db, 'closed_at IS NULL ORDER BY started_on, rowid');
  const active = activeTemplates(db);
  const templates = db.all<TemplateRow>('SELECT * FROM checklist_template ORDER BY created_at, rowid').map((row) => {
    const repeat = JSON.parse(row.repeat) as RepeatRule;
    const on = active.find(({ id }) => id === row.id);
    const inUse = open.some((list) => list.templateId === row.id);
    const waits = on && !inUse;
    const next = waits ? nextStart(repeat, today, dates) : null;
    return {
      id: row.id,
      title: row.title,
      repeat,
      items: templateItems(db, row.id),
      draft: row.draft !== 0,
      active: row.active_since !== null,
      waiting: waits ? { next, passed: next === null && latestStart(repeat, today, dates) !== null } : null,
      again: on && inUse ? startsAgain(on, today, dates) : null,
    };
  });
  return { templates, open };
}

/** When the one in use makes way for the next, by the rule that will start it. */
function startsAgain(template: ActiveTemplate, today: string, dates: SchoolDates): ChecklistTemplate['again'] {
  const latest = latestStart(template.rule, today, dates);
  if (latest !== null && isNewStart(template, latest)) return { next: null, atNextUnlock: true };
  let next = nextStart(template.rule, today, dates);
  while (next !== null && !isNewStart(template, next)) next = nextStart(template.rule, next, dates);
  return { next, atNextUnlock: false };
}

/** The ones from a template that have been closed, newest first. */
export function history(db: Db, templateId: string): Checklist[] {
  return readChecklists(db, 'closed_at IS NOT NULL AND template_id = ? ORDER BY started_on DESC, rowid DESC', [
    templateId,
  ]);
}

/**
 * Hers are saved turned off, like a starter. An edit changes the next one started, and ends the draft.
 * A new repeat counts from today, and leaves one that is in use until its next date.
 */
export function saveTemplate(
  db: Db,
  input: { id: string | null; title: string; repeat: RepeatRule; items: string[] },
  now: Date,
): string {
  const { title, items } = checkTemplate(input.title, input.items);
  const repeat = JSON.stringify(input.repeat);
  const id = input.id ?? randomUUID();
  if (input.id === null) {
    db.run('INSERT INTO checklist_template(id, title, repeat, draft, created_at) VALUES(?, ?, ?, 0, ?)', [
      id,
      title,
      repeat,
      now.toISOString(),
    ]);
  }
  const before = input.id === null ? null : templateRow(db, id).repeat;
  if (before !== null) {
    db.run(
      `UPDATE checklist_template SET title = ?, repeat = ?, draft = 0,
         active_since = CASE WHEN ? THEN NULL ELSE active_since END WHERE id = ?`,
      [title, repeat, input.repeat.kind === 'manual' ? 1 : 0, id],
    );
    db.run('DELETE FROM checklist_template_item WHERE template_id = ?', [id]);
  }
  addTemplateItems(db, id, items);
  if (before !== null && before !== repeat) countFromToday(db, id, input.repeat, localDate(now), now);
  return id;
}

/** For a new repeat of one that is on. With none in use, it is as if it had just been turned on. */
function countFromToday(db: Db, id: string, rule: RepeatRule, today: string, now: Date): void {
  if (templateRow(db, id).active_since === null) return;
  db.run('UPDATE checklist_template SET active_since = ? WHERE id = ?', [today, id]);
  const inUse = db.get('SELECT 1 FROM checklist WHERE template_id = ? AND closed_at IS NULL', [id]);
  if (!inUse) startOnTurningOn(db, id, rule, today, now);
}

/** The checklist in use is closed with it, because nothing else could ever close it. */
export function deleteTemplate(db: Db, id: string, now: Date): void {
  closeOpen(db, id, now);
  db.run('DELETE FROM checklist_template WHERE id = ?', [id]);
}

/**
 * A weekly or monthly one starts at once, unless this week's or month's is in use already.
 * The others start at once if they are due.
 */
export function setActive(db: Db, id: string, active: boolean, today: string, now: Date): void {
  const row = templateRow(db, id);
  const rule = JSON.parse(row.repeat) as RepeatRule;
  if (rule.kind === 'manual') throw new PlainError('That checklist does not repeat. Use Start now.');
  if (active === (row.active_since !== null)) return;
  db.run('UPDATE checklist_template SET active_since = ? WHERE id = ?', [active ? today : null, id]);
  if (active) startOnTurningOn(db, id, rule, today, now);
}

function startOnTurningOn(db: Db, id: string, rule: RepeatRule, today: string, now: Date): void {
  if (rule.kind !== 'weekly' && rule.kind !== 'monthly') {
    startDueChecklists(db, today, now, id);
    return;
  }
  const periodStart = latestStart(rule, today, getSchoolDates(db))!;
  const inUse = db.get<{ started_on: string }>(
    'SELECT started_on FROM checklist WHERE template_id = ? AND closed_at IS NULL AND started_on >= ?',
    [id, addDays(periodStart, -SAME_START_DAYS[rule.kind])],
  );
  // One that stays counts as begun since it was turned on, or the next unlock could replace it.
  if (inUse) db.run('UPDATE checklist_template SET active_since = ? WHERE id = ?', [inUse.started_on, id]);
  else startNow(db, id, today, now);
}

/** Starts one from the template, and closes the one before it, done or not. */
export function startNow(db: Db, templateId: string, startedOn: string, now: Date): void {
  const { title } = templateRow(db, templateId);
  closeOpen(db, templateId, now);
  const id = randomUUID();
  db.run('INSERT INTO checklist(id, template_id, title, started_on) VALUES(?, ?, ?, ?)', [id, templateId, title, startedOn]);
  templateItems(db, templateId).forEach((text, position) =>
    db.run('INSERT INTO checklist_item(id, checklist_id, text, position) VALUES(?, ?, ?, ?)', [
      randomUUID(),
      id,
      text,
      position,
    ]),
  );
}

export function setItemDone(db: Db, itemId: string, done: boolean, now: Date): void {
  const item = db.get<{ closed_at: string | null }>(
    `SELECT checklist.closed_at FROM checklist_item AS item JOIN checklist ON checklist.id = item.checklist_id
      WHERE item.id = ?`,
    [itemId],
  );
  if (!item || item.closed_at !== null) {
    throw new PlainError('That checklist is closed. A newer one has taken its place.');
  }
  // One that was done already keeps its time.
  db.run('UPDATE checklist_item SET done_at = CASE WHEN ? THEN coalesce(done_at, ?) END WHERE id = ?', [
    done ? 1 : 0,
    now.toISOString(),
    itemId,
  ]);
}

export function makeTask(db: Db, itemId: string, dueDate: string | null, now: Date): Task {
  const item = db.get<{ text: string }>('SELECT text FROM checklist_item WHERE id = ?', [itemId]);
  if (!item) throw new PlainError('That item is no longer there.');
  return addTask(db, { title: item.text, dueDate, source: 'checklist' }, now);
}

export function hasStartersToAdd(db: Db, starters: StarterChecklist[]): boolean {
  return starters.some((starter) => !isSeeded(db, starter));
}

/** Adds the starters that have never been added, turned off and marked as drafts. Says how many. */
export function seedChecklists(db: Db, starters: StarterChecklist[], now: Date): number {
  const fresh = starters.filter((starter) => !isSeeded(db, starter));
  for (const { key, title, repeat, items } of fresh) {
    const id = randomUUID();
    db.run(
      'INSERT INTO checklist_template(id, starter_key, title, repeat, draft, created_at) VALUES(?, ?, ?, ?, 1, ?)',
      [id, key, title, JSON.stringify(repeat), now.toISOString()],
    );
    addTemplateItems(db, id, items);
    db.run('INSERT INTO starter_seed(key) VALUES(?)', [`checklist:${key}`]);
  }
  return fresh.length;
}

/** The templates that are to start one today, and the day that one counts from. */
export function dueStarts(db: Db, today: string): { templateId: string; start: string }[] {
  return startRule(db)(today);
}

/** Reads what starting goes by, once, and then answers `dueStarts` for any number of days. */
export function startRule(db: Db): (day: string) => { templateId: string; start: string }[] {
  const dates = getSchoolDates(db);
  const templates = activeTemplates(db);
  return (day) =>
    templates.flatMap((template) => {
      const start = latestStart(template.rule, day, dates);
      return start !== null && isNewStart(template, start) ? [{ templateId: template.id, start }] : [];
    });
}

interface ActiveTemplate {
  id: string;
  rule: RepeatRule;
  activeSince: string;
  /** The day the newest one from it was begun. */
  newest: string | null;
}

/** The templates that are turned on, in the order they were added. */
function activeTemplates(db: Db): ActiveTemplate[] {
  return db
    .all<Omit<ActiveTemplate, 'rule'> & { repeat: string }>(
      `SELECT id, repeat, active_since AS activeSince,
         (SELECT max(started_on) FROM checklist WHERE template_id = checklist_template.id) AS newest
       FROM checklist_template WHERE active_since IS NOT NULL ORDER BY created_at, rowid`,
    )
    .map(({ repeat, ...template }) => ({ ...template, rule: JSON.parse(repeat) as RepeatRule }));
}

/** True if a start on that day is not the one that the newest was begun for. */
function isNewStart({ rule, activeSince, newest }: ActiveTemplate, start: string): boolean {
  // Nothing is started for the time before it was turned on, or while it was off.
  if (start < activeSince) return false;
  // One begun before that, as under another repeat, was not for this start.
  if (newest === null || newest < activeSince) return true;
  return start > addDays(newest, SAME_START_DAYS[rule.kind]);
}

/** Only one for each template, however long the app was closed. Says how many. */
export function startDueChecklists(db: Db, today: string, now: Date, onlyTemplate?: string): number {
  const due = dueStarts(db, today).filter(({ templateId }) => !onlyTemplate || templateId === onlyTemplate);
  for (const { templateId, start } of due) startNow(db, templateId, start, now);
  return due.length;
}

/** What `onDay` has to do. */
export const startOfDay = (now: Date, starters: StarterChecklist[]) => ({
  needed: (db: Db) => hasStartersToAdd(db, starters) || dueStarts(db, localDate(now)).length > 0,
  run: (db: Db) => {
    seedChecklists(db, starters, now);
    startDueChecklists(db, localDate(now), now);
  },
});

function isSeeded(db: Db, { key }: StarterChecklist): boolean {
  return db.get('SELECT 1 FROM starter_seed WHERE key = ?', [`checklist:${key}`]) !== undefined;
}

function templateRow(db: Db, id: string): TemplateRow {
  const row = db.get<TemplateRow>('SELECT * FROM checklist_template WHERE id = ?', [id]);
  if (!row) throw new PlainError('That checklist is no longer there.');
  return row;
}

function templateItems(db: Db, templateId: string): string[] {
  return db
    .all<{ text: string }>('SELECT text FROM checklist_template_item WHERE template_id = ? ORDER BY position', [templateId])
    .map(({ text }) => text);
}

function addTemplateItems(db: Db, templateId: string, items: string[]): void {
  items.forEach((text, position) =>
    db.run('INSERT INTO checklist_template_item(id, template_id, text, position) VALUES(?, ?, ?, ?)', [
      randomUUID(),
      templateId,
      text,
      position,
    ]),
  );
}

function closeOpen(db: Db, templateId: string, now: Date): void {
  db.run('UPDATE checklist SET closed_at = ? WHERE template_id = ? AND closed_at IS NULL', [now.toISOString(), templateId]);
}

function readChecklists(db: Db, where: string, params: string[] = []): Checklist[] {
  return db
    .all<{ id: string; template_id: string | null; title: string; started_on: string; closed_at: string | null }>(
      `SELECT * FROM checklist WHERE ${where}`,
      params,
    )
    .map((row) => ({
      id: row.id,
      templateId: row.template_id,
      title: row.title,
      startedOn: row.started_on,
      closed: row.closed_at !== null,
      items: db
        .all<{ id: string; text: string; done_at: string | null }>(
          'SELECT id, text, done_at FROM checklist_item WHERE checklist_id = ? ORDER BY position',
          [row.id],
        )
        .map(({ id, text, done_at }) => ({ id, text, done: done_at !== null })),
    }));
}

/** The text without the spaces and empty lines around it, held to the limits of a starter. */
function checkTemplate(title: string, items: string[]): { title: string; items: string[] } {
  const { shape } = starterChecklistSchema;
  const cleanTitle = title.trim();
  const cleanItems = items.map((item) => item.trim()).filter((item) => item !== '');
  if (cleanTitle === '') throw new PlainError('Give the checklist a title.');
  if (!shape.title.safeParse(cleanTitle).success) {
    throw new PlainError('That title is too long. Keep it to 200 characters.');
  }
  if (cleanItems.length === 0) throw new PlainError('Add at least one item.');
  if (cleanItems.some((item) => !shape.items.element.safeParse(item).success)) {
    throw new PlainError('One of the items is too long. Keep each to 500 characters.');
  }
  if (!shape.items.safeParse(cleanItems).success) throw new PlainError('A checklist can have up to 100 items.');
  return { title: cleanTitle, items: cleanItems };
}
