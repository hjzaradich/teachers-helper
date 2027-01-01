import { nativeImage } from 'electron';
import { z } from 'zod';
import { localDate } from '../../../shared/dates';
import type { ClassInfo } from '../../../shared/contract/people';
import { practiceClasses } from '../../content/practice';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import type { FeatureContext } from '../context';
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
const JPEG_QUALITY = 85;

function toJpeg(png: Buffer): Buffer {
  const jpeg = nativeImage.createFromBuffer(png).toJPEG(JPEG_QUALITY);
  if (jpeg.length === 0) throw new Error('A practice sample could not be read');
  return jpeg;
}

// In her order. Students who have left are not counted.
function listClasses(db: Db): ClassInfo[] {
  return db
    .all<Omit<ClassInfo, 'practice'> & { practice: number }>(
      `SELECT id, name, practice, seat_rows AS seatRows, seat_cols AS seatCols,
         (SELECT count(*) FROM enrolment WHERE class_id = class.id AND left_on IS NULL) AS students
       FROM class ORDER BY position, rowid`,
    )
    .map((row) => ({ ...row, practice: row.practice !== 0 }));
}

/** Called once, at start-up. */
export function registerPeople({ vault, clock, onDay, attachments }: FeatureContext): void {
  onDay(() => {
    if (!vault.read(isUnseeded)) return;
    vault.write((db) => seedStarters(db, clock.now()), STARTER_TABLES);
  });

  handle('classes:list', z.void(), () => vault.read(listClasses), UNLOCKED);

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
      const { sampleIds } = vault.write(removePractice, PRACTICE_TABLES);
      // Rows before files, and saved, so that a crash cannot bring back a row without its file.
      await vault.flush();
      await attachments.remove(sampleIds);
    },
    UNLOCKED,
  );
}
