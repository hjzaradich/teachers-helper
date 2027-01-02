import { nativeImage } from 'electron';
import { z } from 'zod';
import { localDate } from '../../../shared/dates';
import { practiceClasses } from '../../content/practice';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { FeatureContext } from '../context';
import {
  addStudents,
  codeListDoc,
  createClass,
  deleteClass,
  deleteStudent,
  getClass,
  getRosterDraft,
  getStudent,
  isSchoolOk,
  listClasses,
  listStudents,
  removeStudent,
  renameClass,
  rosterDraftSchema,
  setRosterDraft,
  updateStudent,
} from './classes';
import { hasPractice, loadPractice, planSamples, removePractice } from './practice';
import { isUnseeded, seedStarters } from './seed';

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
const JPEG_QUALITY = 85;

const id = z.string();
const byId = z.strictObject({ id });
const text = z.string().max(200);
const className = z.string().max(100);
// A whole year's students at once is far below this.
const entries = z.array(z.strictObject({ name: text, sortName: text, studentId: id.optional() })).max(500);

function toJpeg(png: Buffer): Buffer {
  const jpeg = nativeImage.createFromBuffer(png).toJPEG(JPEG_QUALITY);
  if (jpeg.length === 0) throw new Error('A practice sample could not be read');
  return jpeg;
}

/** Called once, at start-up. */
export function registerPeople({ vault, clock, onDay, attachments, printer }: FeatureContext): void {
  onDay(() => {
    if (!vault.read(isUnseeded)) return;
    vault.write((db) => seedStarters(db, clock.now()), STARTER_TABLES);
  });

  /** Rows before files, and saved, so that a crash cannot bring back a row without its file. */
  const removeFiles = async ({ sampleIds }: { sampleIds: string[] }) => {
    await vault.flush();
    await attachments.remove(sampleIds);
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
    (req) => removeFiles(vault.write((db) => deleteClass(db, req.id), DELETE_TABLES)),
    UNLOCKED,
  );
  handle(
    'classes:addStudents',
    z.strictObject({ id, students: entries }),
    (input) => vault.write((db) => addStudents(db, input.id, input.students, clock.now()), ROSTER_TABLES),
    UNLOCKED,
  );
  handle(
    'classes:removeStudent',
    z.strictObject({ id, studentId: id }),
    (input) => vault.write((db) => removeStudent(db, input.id, input.studentId, clock.now()), ROSTER_TABLES),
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
    (req) => removeFiles(vault.write((db) => deleteStudent(db, req.id), DELETE_TABLES)),
    UNLOCKED,
  );

  handle('practice:status', z.void(), () => ({ loaded: vault.read(hasPractice) }), UNLOCKED);
  handle(
    'practice:load',
    z.void(),
    async () => {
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
    },
    UNLOCKED,
  );
  handle(
    'practice:remove',
    z.void(),
    async () => {
      await removeFiles(vault.write(removePractice, PRACTICE_TABLES));
    },
    UNLOCKED,
  );
}
