import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { LabContent, StarterLab } from '../../../shared/content-formats';
import type { Lab, LabRun, LabSummary } from '../../../shared/contract/labs';
import { SAFETY_STEPS, writtenPrepSteps } from '../../../shared/labs/words';
import type { SafetyStep } from '../../../shared/types';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';

/** A change to one of these can make a lab less safe, so the safety check starts over. See also `prepTexts`. */
const SAFETY_FIELDS = ['materials', 'equipment', 'procedures', 'hazards'] as const satisfies (keyof LabContent)[];

/** What prep is done counts for the safety check too, but not on which day or in which order. */
const prepTexts = (lab: LabContent) => writtenPrepSteps(lab).map(({ text }) => text).sort();

interface LabRow {
  id: string;
  unit_id: string | null;
  unit_name: string | null;
  content: string;
  source: Lab['source'];
  verified_at: string | null;
}

interface RunRow {
  id: string;
  date: string;
  sections: number;
  groups_per_section: number;
  spare_percent: number;
}

const SELECT_LABS = 'SELECT lab.*, unit.name AS unit_name FROM lab LEFT JOIN unit ON unit.id = lab.unit_id';

/** By title. */
export function listLabs(db: Db): LabSummary[] {
  return db
    .all<LabRow>(`${SELECT_LABS} ORDER BY lab.title COLLATE NOCASE, lab.created_at, lab.rowid`)
    .map((row) => {
      const { title, topic, drivingQuestion, periods, costPerGroup, equipment } = contentOf(row);
      return {
        id: row.id,
        title,
        topic,
        drivingQuestion,
        periods,
        costPerGroup,
        equipment: equipment.map(({ name }) => name),
        unitId: row.unit_id,
        unitName: row.unit_name,
        verified: row.verified_at !== null,
        safetyDone: Object.values(safetyOf(db, row.id)).filter(Boolean).length,
      };
    });
}

export function getLab(db: Db, id: string): Lab {
  const row = findLab(db, id);
  return {
    id: row.id,
    content: contentOf(row),
    unitId: row.unit_id,
    source: row.source,
    verified: row.verified_at !== null,
    safety: safetyOf(db, id),
    runs: runsOf(db, id),
  };
}

/** A lab without an id is a new one of her own, which needs no verifying. Must run inside a transaction. */
export function saveLab(
  db: Db,
  input: { id: string | null; content: LabContent; unitId: string | null },
  now: Date,
): { id: string; safetyReset: boolean } {
  const { content, unitId } = input;
  const before = input.id === null ? null : contentOf(findLab(db, input.id));
  if (unitId !== null && !db.get('SELECT 1 FROM unit WHERE id = ?', [unitId])) {
    throw new PlainError('That unit is no longer there. Choose another one.');
  }
  if (input.id === null || !before) {
    return { id: insertLab(db, { content, unitId, source: 'own', verified: true }, now), safetyReset: false };
  }

  const { id } = input;
  db.run('UPDATE lab SET unit_id = ?, title = ?, content = ?, updated_at = ? WHERE id = ?', [
    unitId,
    content.title,
    JSON.stringify(content),
    now.toISOString(),
    id,
  ]);
  // Not by comparing the stored texts: the same content can have its keys in another order.
  const mayBeLessSafe =
    SAFETY_FIELDS.some((field) => !isDeepStrictEqual(content[field], before[field])) ||
    !isDeepStrictEqual(prepTexts(content), prepTexts(before));
  const safetyReset = mayBeLessSafe && Object.values(safetyOf(db, id)).some(Boolean);
  if (mayBeLessSafe) db.run('DELETE FROM lab_safety WHERE lab_id = ?', [id]);
  return { id, safetyReset };
}

/** One that is verified already keeps its time. */
export function setLabVerified(db: Db, id: string, verified: boolean, now: Date): void {
  findLab(db, id);
  db.run('UPDATE lab SET verified_at = CASE WHEN ? THEN coalesce(verified_at, ?) END WHERE id = ?', [
    verified ? 1 : 0,
    now.toISOString(),
    id,
  ]);
}

/** Its planned dates and their prep tasks go with it. Other tasks about it stay, without the link. */
export function deleteLab(db: Db, id: string): void {
  db.run('DELETE FROM lab WHERE id = ?', [id]);
}

// Starter checklists share the table.
const seedKey = ({ key }: StarterLab) => `lab:${key}`;

/** The starters that have never been added. */
export function unseeded(db: Db, starters: StarterLab[]): StarterLab[] {
  const seeded = new Set(db.all<{ key: string }>('SELECT key FROM starter_seed').map(({ key }) => key));
  return starters.filter((starter) => !seeded.has(seedKey(starter)));
}

/** Adds each starter once, so one she deletes does not come back. Must run inside a transaction. */
export function seedLabs(db: Db, starters: StarterLab[], now: Date): void {
  for (const starter of unseeded(db, starters)) {
    db.run('INSERT INTO starter_seed(key) VALUES(?)', [seedKey(starter)]);
    if (db.get('SELECT 1 FROM lab WHERE starter_key = ?', [starter.key])) continue;
    insertLab(db, { content: starter.lab, unitId: null, source: 'starter', verified: false, starterKey: starter.key }, now);
  }
}

function insertLab(
  db: Db,
  lab: Pick<Lab, 'content' | 'unitId' | 'source' | 'verified'> & { starterKey?: string },
  now: Date,
): string {
  const id = randomUUID();
  const time = now.toISOString();
  db.run(
    `INSERT INTO lab(id, starter_key, unit_id, title, content, source, verified_at, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, lab.starterKey ?? null, lab.unitId, lab.content.title, JSON.stringify(lab.content), lab.source,
      lab.verified ? time : null, time, time,
    ],
  );
  return id;
}

function findLab(db: Db, id: string): LabRow {
  const row = db.get<LabRow>(`${SELECT_LABS} WHERE lab.id = ?`, [id]);
  if (!row) throw new PlainError('That lab is no longer there.');
  return row;
}

// Checked before it was stored.
const contentOf = (row: LabRow) => JSON.parse(row.content) as LabContent;

function safetyOf(db: Db, labId: string): Lab['safety'] {
  const rows = db.all<{ step: string; confirmed_at: string }>('SELECT step, confirmed_at FROM lab_safety WHERE lab_id = ?', [
    labId,
  ]);
  const confirmed = new Map(rows.map(({ step, confirmed_at }) => [step, confirmed_at]));
  return Object.fromEntries(SAFETY_STEPS.map((step) => [step, confirmed.get(step) ?? null])) as Record<
    SafetyStep,
    string | null
  >;
}

function runsOf(db: Db, labId: string): LabRun[] {
  return db
    .all<RunRow>('SELECT * FROM lab_run WHERE lab_id = ? ORDER BY date, created_at, rowid', [labId])
    .map((run) => ({
      id: run.id,
      labId,
      date: run.date,
      sections: run.sections,
      groupsPerSection: run.groups_per_section,
      sparePercent: run.spare_percent,
    }));
}
