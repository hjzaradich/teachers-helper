// Conference sheets in the database. The functions that write must run inside a transaction.
import { isDeepStrictEqual } from 'node:util';
import type { ConferenceInvoke, ConferenceSheet } from '../../../shared/contract/conference';
import type { TimelineEntry } from '../../../shared/contract/people';
import { kept } from '../../../shared/conference/choose';
import { draftSheet, SHEET_LIMITS, type SheetContent, type SheetEvidence } from '../../../shared/conference/draft';
import { namesWithCodes } from '../../../shared/people/labels';
import type { StudentRef } from '../../../shared/people/types';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import { getClass, getStudent } from '../people/classes';
import { isScoreFinal } from '../people/final';
import { timeline } from '../people/timeline';
import { listSamples } from '../samples/samples';

const NO_SHEET = 'That conference sheet is not there any more. Go back, and open it again.';
const NOT_A_SCORE = 'The scores on this sheet are not the ones it was made from. Go back, and open it again.';
const UNFINISHED = 'This sheet shows work that is not final any more. Use “Bring in the new scores”, or take that work off.';
const NOT_THEIRS = 'That work sample is not one of this student’s.';

type Scores = ConferenceSheet['available'];
/** What is kept in the row. `available` is what the sheet was drafted from, to tell when that has changed. */
interface Stored {
  content: SheetContent;
  available: Scores;
}

type Score = Extract<TimelineEntry, { kind: 'score' }>;
type Comment = SheetEvidence['comments'][number];

/** Notes and final work of one student. Nothing that is not final gets as far as a draft. */
export function evidenceFor(db: Db, studentId: string): SheetEvidence {
  const entries = timeline(db, studentId);
  // `open` is what was only begun, as for a student who left before the class was marked final.
  const final = entries.filter((entry): entry is Score => entry.kind === 'score' && entry.final && entry.status !== 'open');
  return {
    notes: entries.flatMap((entry) =>
      entry.kind === 'note'
        ? [{ text: entry.note.text, day: entry.note.day, tagName: entry.note.tag?.name ?? null, tone: entry.note.tag?.tone ?? null }]
        : [],
    ),
    comments: final.flatMap(({ assignmentId, title, day }) =>
      db
        .all<Pick<Comment, 'text' | 'topic' | 'kind'>>(
          'SELECT text, topic, kind FROM comment_use WHERE student_id = ? AND assignment_id = ? ORDER BY at DESC, rowid DESC',
          [studentId, assignmentId],
        )
        .map((comment) => ({ ...comment, assignment: title, day, final: true })),
    ),
    // The older first, which is the order that stays within a day.
    results: final
      .map(({ assignmentId, title, day, status, percent }) => ({ assignmentId, assignment: title, day, final: true, status, percent }))
      .reverse(),
    samples: listSamples(db, studentId).map(({ id, day }) => ({ id, day })),
  };
}

const scoresOf = ({ trend, missing }: SheetContent): Scores => ({ trend, missing });
const scoresNow = (db: Db, studentId: string): Scores => scoresOf(draftSheet(evidenceFor(db, studentId)));

/** Without the samples that have been deleted since, which is no change of hers. */
function withoutGone(db: Db, content: SheetContent): SheetContent {
  const there = (id: string) => !!db.get('SELECT 1 FROM sample WHERE id = ?', [id]);
  return { ...content, sampleIds: content.sampleIds.filter(there) };
}

function read(db: Db, studentId: string): (Stored & { approvedAt: string | null }) | null {
  const row = db.get<{ stored: string; approvedAt: string | null }>(
    'SELECT content AS stored, approved_at AS approvedAt FROM conference_sheet WHERE student_id = ?',
    [studentId],
  );
  if (!row) return null;
  const { content, available } = JSON.parse(row.stored) as Stored;
  return { content: withoutGone(db, content), available, approvedAt: row.approvedAt };
}

function existing(db: Db, studentId: string) {
  const found = read(db, studentId);
  if (!found) throw new PlainError(NO_SHEET);
  return found;
}

/** Whatever is written is a draft until it is approved. */
function write(db: Db, studentId: string, stored: Stored, now: Date): void {
  db.run('UPDATE conference_sheet SET content = ?, approved_at = NULL, updated_at = ? WHERE student_id = ?', [
    JSON.stringify(stored), now.toISOString(), studentId,
  ]);
}

/** The final scores or missing work are no longer those the sheet was drafted from. */
export function isOutdated(db: Db, studentId: string): boolean {
  return !isDeepStrictEqual(existing(db, studentId).available, scoresNow(db, studentId));
}

const refOf = ({ id, code, name, preferredName, practice }: StudentRef): StudentRef => ({ id, code, name, preferredName, practice });

export function getSheet(db: Db, studentId: string): ConferenceSheet | null {
  const found = read(db, studentId);
  return (
    found && {
      student: refOf(getStudent(db, studentId)),
      ...found,
      outdated: isOutdated(db, studentId),
      unfinished: showsUnfinished(db, studentId, found.content),
    }
  );
}

function drafted(db: Db, studentId: string): Stored {
  const content = draftSheet(evidenceFor(db, studentId));
  return { content, available: scoresOf(content) };
}

/** By a statement that cannot write over a sheet that is there. */
const insert = (db: Db, studentId: string, now: Date) =>
  db.run('INSERT OR IGNORE INTO conference_sheet(student_id, content, updated_at) VALUES(?, ?, ?)', [
    studentId, JSON.stringify(drafted(db, studentId)), now.toISOString(),
  ]);

const hasSheet = (db: Db, studentId: string) => !!db.get('SELECT 1 FROM conference_sheet WHERE student_id = ?', [studentId]);

/** Only `replace` can touch a sheet that is there. Without it, that one is given back as it is. */
export function draftNew(db: Db, studentId: string, replace: boolean, now: Date): ConferenceSheet {
  getStudent(db, studentId);
  if (!hasSheet(db, studentId)) insert(db, studentId, now);
  else if (replace) write(db, studentId, drafted(db, studentId), now);
  return getSheet(db, studentId)!;
}

/** For everybody in the class now who has no sheet. */
export function draftMissing(db: Db, classId: string, now: Date): { drafted: number } {
  const without = getClass(db, classId).students.filter(({ id }) => !hasSheet(db, id));
  for (const { id } of without) insert(db, id, now);
  return { drafted: without.length };
}

/** Her words, goal and samples stay. */
export function refreshSheet(db: Db, studentId: string, now: Date): ConferenceSheet {
  const { content } = existing(db, studentId);
  const available = scoresNow(db, studentId);
  write(db, studentId, { content: { ...content, ...available }, available }, now);
  return getSheet(db, studentId)!;
}

function checkContent(db: Db, studentId: string, content: SheetContent, available: Scores): void {
  const { strengths, goal, sampleIds, trend, missing } = content;
  if (strengths.length > SHEET_LIMITS.strengths) throw new PlainError('Keep it to three strengths.');
  if (strengths.some(({ text }) => text.length > SHEET_LIMITS.strength)) {
    throw new PlainError(`Keep each strength to ${SHEET_LIMITS.strength} characters.`);
  }
  if (goal && goal.text.length > SHEET_LIMITS.goal) throw new PlainError(`Keep the goal to ${SHEET_LIMITS.goal} characters.`);
  if (!kept(available.trend, trend) || !kept(available.missing, missing)) throw new PlainError(NOT_A_SCORE);
  if (sampleIds.length > SHEET_LIMITS.samples) throw new PlainError('Choose two work samples at most.');
  const theirs = new Set(listSamples(db, studentId).map(({ id }) => id));
  if (new Set(sampleIds).size < sampleIds.length || sampleIds.some((id) => !theirs.has(id))) throw new PlainError(NOT_THEIRS);
}

/** Takes the approval away, unless nothing changed. */
export function saveSheet(db: Db, studentId: string, typed: SheetContent, now: Date): void {
  const before = existing(db, studentId);
  const content = withoutGone(db, typed);
  checkContent(db, studentId, content, before.available);
  if (isDeepStrictEqual(content, before.content)) return;
  write(db, studentId, { content, available: before.available }, now);
}

/** Shows a score or missing work of an assignment that has been reopened or deleted since. Families see final work only. */
const showsUnfinished = (db: Db, studentId: string, { trend, missing }: SheetContent): boolean =>
  [...trend, ...missing].some(({ assignmentId }) => !isScoreFinal(db, assignmentId, studentId));

export function setApproved(db: Db, studentId: string, approved: boolean, now: Date): void {
  const { content } = existing(db, studentId);
  if (approved && showsUnfinished(db, studentId, content)) throw new PlainError(UNFINISHED);
  db.run('UPDATE conference_sheet SET approved_at = ? WHERE student_id = ?', [approved ? now.toISOString() : null, studentId]);
}

/** Who is in the class now, by last name. */
export function listSheets(db: Db, classId: string): ConferenceInvoke['conference:list'][1] {
  return getClass(db, classId).students.map((student) => {
    const sheet = read(db, student.id);
    return {
      student: refOf(student),
      state: !sheet ? 'none' : sheet.approvedAt === null ? 'draft' : 'approved',
      outdated: !!sheet && isOutdated(db, student.id),
    };
  });
}

interface ApprovedSheet extends Stored {
  student: StudentRef;
  /** Of the classes the student is in now. */
  classNames: string[];
  samples: { id: string; title: string }[];
}

/** What may be printed: every sheet that was asked for is approved and shows final work only, or none is given. */
export function approvedSheets(db: Db, studentIds: string[]): ApprovedSheet[] {
  const ids = [...new Set(studentIds)];
  if (ids.length === 0) throw new PlainError('There is no approved conference sheet to print.');
  const sheets = ids.map((id) => ({ student: getStudent(db, id), sheet: read(db, id) }));
  const [first, ...others] = sheets.filter(({ sheet }) => !sheet || sheet.approvedAt === null);
  if (first) {
    throw new PlainError(
      others.length === 0
        ? `The conference sheet of ${first.student.name} is not approved. Approve it first.`
        : `${others.length + 1} of these conference sheets are not approved. Approve them first.`,
    );
  }
  const unfinished = sheets.filter(({ student, sheet }) => showsUnfinished(db, student.id, sheet!.content));
  if (unfinished.length > 0) {
    const names = namesWithCodes(sheets.map(({ student }) => student));
    const whose = unfinished.map(({ student }) => names.get(student.id)).join(', ');
    throw new PlainError(
      unfinished.length === 1
        ? `The conference sheet of ${whose} shows work that is not final any more. Open it, and use “Bring in the new scores”.`
        : `These conference sheets show work that is not final any more: ${whose}. Open each, and use “Bring in the new scores”.`,
    );
  }
  return sheets.map(({ student, sheet }) => {
    const { content, available } = sheet!;
    const samples = listSamples(db, student.id);
    return {
      student: refOf(student),
      classNames: student.classes.map(({ name }) => name),
      content,
      available,
      samples: content.sampleIds.flatMap((id) => samples.filter((sample) => sample.id === id).map(({ title }) => ({ id, title }))),
    };
  });
}
