import { nativeImage } from 'electron';
import { z } from 'zod';
import { localDate } from '../../../shared/dates';
import { practiceClasses } from '../../content/practice';
import { logFailure } from '../../failures';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { FeatureContext } from '../context';
import {
  addToRoster,
  codeListDoc,
  createClass,
  deleteClass,
  deleteStudent,
  dropPracticeDrafts,
  getClass,
  getRosterDraft,
  getStudent,
  isSchoolOk,
  listClasses,
  listStudents,
  removeStudent,
  renameClass,
  rosterDraftSchema,
  setGrid,
  setRosterDraft,
  setSeat,
  updateStudent,
} from './classes';
import { studentDataDeleter } from './delete-all';
import { fieldsSchema, getFormDraft, setFormDraft } from './form-drafts';
import {
  addNote,
  deleteContact,
  deleteNote,
  deleteTag,
  dropNoteDraft,
  getNoteDraft,
  getUnnoticedDays,
  JustDeleted,
  listTags,
  saveContact,
  saveTag,
  searchNotes,
  setNoteDraft,
  setUnnoticedDays,
  unnoticed,
  updateNote,
} from './notes';
import { hasPractice, loadPractice, planSamples, removePractice } from './practice';
import { isUnseeded, seedStarters } from './seed';
import { timeline } from './timeline';

const UNLOCKED = { requiresUnlocked: true };
const STARTER_TABLES = ['tag', 'rubric', 'criterion', 'level', 'comment'];
// Everything that loading or removing the practice class can change. A task can be about a student.
const PRACTICE_TABLES = [
  'class', 'student', 'enrolment', 'seat', 'keep_apart', 'picked', 'group_member', 'note', 'note_draft', 'contact',
  'assignment', 'assignment_class', 'rubric', 'criterion', 'level', 'score', 'criterion_score', 'comment_use',
  'sample', 'conference_sheet', 'task',
];
// Everything that a change to a roster, or deleting a class or student, can touch.
const ROSTER_TABLES = ['class', 'student', 'enrolment', 'seat', 'group_member', 'picked', 'app_value'];
// A practice assignment goes with the last class that has it, and with it all that hangs on it.
const ASSIGNMENT_TABLES = ['assignment', 'assignment_class', 'rubric', 'criterion', 'level'];
const DELETE_TABLES = [
  ...ROSTER_TABLES, 'keep_apart', 'note', 'note_draft', 'contact', 'score', 'criterion_score', 'comment_use', 'sample',
  'conference_sheet', 'task', 'draft', ...ASSIGNMENT_TABLES,
];
// Deleting a tag clears it from notes and drafts.
const TAG_TABLES = ['tag', 'note', 'note_draft'];
const JPEG_QUALITY = 85;

const id = z.string();
const byId = z.strictObject({ id });
const text = z.string().max(200);
const className = z.string().max(100);
// Far above what is allowed, which saving says in words. A draft keeps all she typed.
const longText = z.string().max(100_000);
const tagId = id.nullable();
// More than the box for names holds. How many can be added at once is said in words.
const entries = z.array(z.strictObject({ name: text, sortName: text, studentId: id.optional() })).max(100_000);

function toJpeg(png: Buffer): Buffer {
  const jpeg = nativeImage.createFromBuffer(png).toJPEG(JPEG_QUALITY);
  if (jpeg.length === 0) throw new Error('A practice sample could not be read');
  return jpeg;
}

const FILES_LEFT =
  'That is deleted, but the encrypted file of a work sample could not be removed yet. The app removes it by itself later.';

/** Called once, at start-up. */
export function registerPeople(context: FeatureContext): void {
  const { vault, clock, onDay, attachments, printer } = context;
  registerNotes(context);

  onDay(() => {
    if (!vault.read(isUnseeded)) return;
    vault.write((db) => seedStarters(db, clock.now()), STARTER_TABLES);
  });

  /** Rows before files, and saved, so that a crash cannot bring back a row without its file. */
  const removeFiles = async ({ sampleIds }: { sampleIds: string[] }) => {
    await vault.flush();
    try {
      await attachments.remove(sampleIds);
    } catch (error) {
      logFailure('The files of deleted work samples could not be removed', error);
      throw new PlainError(FILES_LEFT);
    }
  };

  handle('classes:list', z.void(), () => vault.read(listClasses), UNLOCKED);
  handle('classes:get', byId, (req) => vault.read((db) => getClass(db, req.id)), UNLOCKED);
  handle('classes:schoolOk', z.void(), () => vault.read(isSchoolOk), UNLOCKED);
  handle(
    'classes:create',
    z.strictObject({ name: className, students: entries, schoolOk: z.boolean() }),
    (input) => vault.write((db) => createClass(db, input, clock.now()), [...ROSTER_TABLES, 'draft']),
    UNLOCKED,
  );
  handle(
    'classes:getDraft',
    z.strictObject({ classId: id.nullable() }),
    (req) => vault.read((db) => getRosterDraft(db, req.classId)),
    UNLOCKED,
  );
  handle(
    'classes:setDraft',
    z.strictObject({ classId: id.nullable(), draft: rosterDraftSchema.nullable() }),
    // Only 'draft', or the screens would read the students again at every letter.
    (input) => vault.write((db) => setRosterDraft(db, input.classId, input.draft, clock.now()), ['draft']),
    UNLOCKED,
  );
  handle(
    'classes:rename',
    z.strictObject({ id, name: className }),
    (input) => vault.write((db) => renameClass(db, input.id, input.name), ['class']),
    UNLOCKED,
  );
  handle(
    'classes:delete',
    byId,
    (req) => context.holdQuit(removeFiles(vault.write((db) => deleteClass(db, req.id), DELETE_TABLES))),
    UNLOCKED,
  );
  handle(
    'classes:addStudents',
    z.strictObject({ id, students: entries }),
    (input) => vault.write((db) => addToRoster(db, input.id, input.students, clock.now()), [...ROSTER_TABLES, 'draft']),
    UNLOCKED,
  );
  handle(
    'classes:removeStudent',
    z.strictObject({ id, studentId: id }),
    (input) => vault.write((db) => removeStudent(db, input.id, input.studentId, clock.now()), ROSTER_TABLES),
    UNLOCKED,
  );
  handle(
    'classes:setGrid',
    z.strictObject({ id, rows: z.number(), cols: z.number() }),
    (input) => vault.write((db) => setGrid(db, input.id, input.rows, input.cols), ['class', 'seat']),
    UNLOCKED,
  );
  handle(
    'classes:setSeat',
    z.strictObject({ id, studentId: id, seat: z.strictObject({ row: z.number().int(), col: z.number().int() }).nullable() }),
    (input) => vault.write((db) => setSeat(db, input.id, input.studentId, input.seat), ['seat']),
    UNLOCKED,
  );
  handle(
    'classes:printCodes',
    z.strictObject({ id, to: z.enum(['printer', 'file']) }),
    (input) => printer.output(vault.read((db) => codeListDoc(getClass(db, input.id))), input.to),
    UNLOCKED,
  );

  handle('students:list', z.void(), () => vault.read(listStudents), UNLOCKED);
  handle('students:get', byId, (req) => vault.read((db) => getStudent(db, req.id)), UNLOCKED);
  handle(
    'students:update',
    z.strictObject({
      id,
      name: z.string().max(100),
      sortName: text,
      preferredName: z.string().max(100),
      pronunciation: text,
    }),
    // A task shows the name of the student it is about.
    (input) => vault.write((db) => updateStudent(db, input), ['student', 'task']),
    UNLOCKED,
  );
  handle(
    'students:delete',
    byId,
    (req) => context.holdQuit(removeFiles(vault.write((db) => deleteStudent(db, req.id), DELETE_TABLES))),
    UNLOCKED,
  );

  const studentData = studentDataDeleter({
    vault,
    attachments,
    attachmentsDir: context.paths.attachmentsDir,
    backups: context.backups,
    backupDir: () => context.settings.get().backupDir,
    clock,
  });
  handle(
    'students:deleteAll',
    z.strictObject({ passcode: z.string(), backupsToo: z.boolean() }),
    (req) => context.holdQuit(studentData.remove(req)),
    UNLOCKED,
  );
  handle('students:deletionLeft', z.void(), () => studentData.left(), UNLOCKED);
  handle(
    'students:finishDeletion',
    z.strictObject({ passcode: z.string() }),
    (req) => context.holdQuit(studentData.finish(req)),
    UNLOCKED,
  );
  handle('students:leaveDeletion', z.void(), () => studentData.leave(), UNLOCKED);

  handle('practice:status', z.void(), () => ({ loaded: vault.read(hasPractice) }), UNLOCKED);
  const loadPracticeClass = async () => {
    // Asked first, so that no file is written for nothing.
    if (vault.read(hasPractice)) throw new PlainError('The practice class is already loaded.');
    const samples = planSamples(practiceClasses, toJpeg);
    const ids = samples.map((s) => s.id);
    try {
      // Files before rows, so that no row is ever without its file.
      for (const s of samples) await attachments.write(s.id, 'file', s.key, s.bytes);
      const now = clock.now();
      vault.write((db) => {
        // The notes need the tags.
        seedStarters(db, now);
        loadPractice(db, practiceClasses, samples, localDate(now), now);
      }, [...new Set([...PRACTICE_TABLES, ...STARTER_TABLES])]);
    } catch (error) {
      await attachments.remove(ids);
      throw error;
    }
  };
  handle('practice:load', z.void(), () => context.holdQuit(loadPracticeClass()), UNLOCKED);
  handle(
    'practice:remove',
    z.void(),
    () => {
      const removed = vault.write(
        (db) => {
          dropPracticeDrafts(db);
          return removePractice(db);
        },
        [...PRACTICE_TABLES, 'draft'],
      );
      return context.holdQuit(removeFiles(removed));
    },
    UNLOCKED,
  );
}

/** Notes, finding them, tags, family contacts and the timeline. */
function registerNotes({ vault, clock }: FeatureContext): void {
  const justDeleted = new JustDeleted();
  vault.on('state', (state) => {
    if (state === 'locked') justDeleted.clear();
  });
  // However a student is deleted, what was deleted of theirs goes too.
  vault.on('changed', (tables) => {
    if (!tables.includes('student')) return;
    justDeleted.keepOnly((studentId) => vault.read((db) => !!db.get('SELECT 1 FROM student WHERE id = ?', [studentId])));
  });
  const undo = (deletedId: string, what: 'note' | 'contact') => {
    const deleted = justDeleted.take(deletedId);
    if (!deleted) throw new PlainError(`It is too late to undo. The ${what} stays deleted.`);
    vault.write(deleted.restore, [what]);
  };

  handle(
    'students:timeline',
    byId,
    (req) =>
      vault.read((db) => {
        getStudent(db, req.id);
        return timeline(db, req.id);
      }),
    UNLOCKED,
  );

  const draftOf = { form: z.enum(['contact', 'task', 'tag']), studentId: id.nullable() };
  handle(
    'people:getDraft',
    z.strictObject(draftOf),
    (req) => vault.read((db) => getFormDraft(db, req.form, req.studentId)),
    UNLOCKED,
  );
  handle(
    'people:setDraft',
    z.strictObject({ ...draftOf, fields: fieldsSchema.nullable() }),
    (input) => vault.write((db) => setFormDraft(db, input, clock.now()), ['draft']),
    UNLOCKED,
  );

  handle('tags:list', z.void(), () => vault.read(listTags), UNLOCKED);
  handle(
    'tags:save',
    z.strictObject({ id: id.nullable(), name: text, tone: z.enum(['positive', 'neutral', 'corrective']) }),
    (input) =>
      vault.write(
        (db) => {
          const saved = saveTag(db, input);
          // In the same step, so that a new tag is never there with its draft.
          if (input.id === null) setFormDraft(db, { form: 'tag', studentId: null, fields: null }, clock.now());
          return saved;
        },
        input.id === null ? [...TAG_TABLES, 'draft'] : TAG_TABLES,
      ),
    UNLOCKED,
  );
  handle('tags:delete', byId, (req) => vault.write((db) => deleteTag(db, req.id), TAG_TABLES), UNLOCKED);

  handle(
    'notes:add',
    z.strictObject({ studentId: id, tagId, text: longText, source: z.enum(['capture', 'seat', 'grading', 'page']) }),
    (input) =>
      vault.write(
        (db) => {
          const note = addNote(db, input, clock.now());
          // A capture is typed in its own window, so what is half typed in a form stays.
          if (input.source !== 'capture') dropNoteDraft(db, input.studentId);
          return note;
        },
        ['note', 'note_draft'],
      ),
    UNLOCKED,
  );
  handle(
    'notes:update',
    z.strictObject({ id, tagId, text: longText }),
    (input) => vault.write((db) => updateNote(db, input), ['note']),
    UNLOCKED,
  );
  handle(
    'notes:delete',
    byId,
    (req) => justDeleted.keep(req.id, vault.write((db) => deleteNote(db, req.id), ['note'])),
    UNLOCKED,
  );
  handle('notes:undoDelete', byId, (req) => undo(req.id, 'note'), UNLOCKED);
  const day = z.string().max(10).nullable();
  handle(
    'notes:search',
    z.strictObject({ text, tagId, classId: id.nullable(), from: day, to: day }),
    (filter) => vault.read((db) => searchNotes(db, filter)),
    UNLOCKED,
  );
  handle(
    'notes:unnoticed',
    z.strictObject({ classId: id }),
    (req) =>
      vault.read((db) => ({
        days: getUnnoticedDays(db),
        students: unnoticed(db, req.classId, localDate(clock.now())),
      })),
    UNLOCKED,
  );
  handle(
    'notes:setUnnoticedDays',
    z.strictObject({ days: z.number() }),
    (input) => vault.write((db) => setUnnoticedDays(db, input.days), ['app_value']),
    UNLOCKED,
  );
  handle(
    'notes:getDraft',
    z.strictObject({ studentId: id }),
    (req) => vault.read((db) => getNoteDraft(db, req.studentId)),
    UNLOCKED,
  );
  handle(
    'notes:setDraft',
    z.strictObject({ studentId: id, text: longText, tagId }),
    // Only 'note_draft', or the screens would read the notes again at every pause.
    (input) => vault.write((db) => setNoteDraft(db, input), ['note_draft']),
    UNLOCKED,
  );

  handle(
    'contacts:save',
    z.strictObject({
      id: id.nullable(),
      studentId: id,
      method: z.enum(['phone', 'email', 'in-person', 'message', 'other']).nullable(),
      topic: longText,
      outcome: longText,
      day: z.string().max(10),
    }),
    (input) =>
      vault.write(
        (db) => {
          const saved = saveContact(db, input, clock.now());
          const { studentId } = input;
          if (input.id === null) setFormDraft(db, { form: 'contact', studentId, fields: null }, clock.now());
          return saved;
        },
        input.id === null ? ['contact', 'draft'] : ['contact'],
      ),
    UNLOCKED,
  );
  handle(
    'contacts:delete',
    byId,
    (req) => justDeleted.keep(req.id, vault.write((db) => deleteContact(db, req.id), ['contact'])),
    UNLOCKED,
  );
  handle('contacts:undoDelete', byId, (req) => undo(req.id, 'contact'), UNLOCKED);
}
