import { z } from 'zod';
import type { ConferenceInvoke } from '../../../shared/contract/conference';
import { localDate } from '../../../shared/dates';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { FeatureContext } from '../context';
import { isLocked, logFailure, readThumb } from '../samples/samples';
import { sheetDocument, type PrintedSheet } from './document';
import { approvedSheets, draftMissing, draftNew, getSheet, listSheets, refreshSheet, saveSheet, setApproved } from './sheets';

const SHEET = ['conference_sheet'];

const studentId = z.string();
const ofStudent = z.strictObject({ studentId });
const line = z.strictObject({ text: z.string(), sources: z.array(z.string()) });
const missing = z.strictObject({ assignmentId: z.string(), title: z.string(), day: z.string() });
// How much of each is checked when it is saved, which then says it in words.
const content = z.strictObject({
  strengths: z.array(line),
  trend: z.array(missing.extend({ percent: z.number() })),
  missing: z.array(missing),
  sampleIds: z.array(z.string()),
  goal: line.nullable(),
});

/** Called once, at start-up. */
export function registerConference(ctx: FeatureContext): void {
  const { vault, clock, printer } = ctx;

  /** Answers a channel. An error is logged by its code only, because a message can hold what is on a sheet. */
  const answer = <K extends keyof ConferenceInvoke>(
    channel: K,
    schema: z.ZodType<ConferenceInvoke[K][0]>,
    fn: (req: ConferenceInvoke[K][0]) => Promise<ConferenceInvoke[K][1]> | ConferenceInvoke[K][1],
  ) =>
    handle<keyof ConferenceInvoke>(
      channel,
      schema,
      async (req) => {
        try {
          return await fn(req as ConferenceInvoke[K][0]);
        } catch (error) {
          if (error instanceof PlainError) throw error;
          if (isLocked(error)) throw new PlainError("Teacher's Helper is locked.");
          logFailure(`${channel} failed`, error);
          throw new PlainError('Something went wrong. Try again.');
        }
      },
      { requiresUnlocked: true },
    );

  answer('conference:list', z.strictObject({ classId: z.string() }), ({ classId }) => vault.read((db) => listSheets(db, classId)));
  answer('conference:get', ofStudent, (req) => vault.read((db) => getSheet(db, req.studentId)));
  answer('conference:draft', ofStudent.extend({ replace: z.boolean() }), (req) =>
    vault.write((db) => draftNew(db, req.studentId, req.replace, clock.now()), SHEET),
  );
  answer('conference:draftMissing', z.strictObject({ classId: z.string() }), ({ classId }) =>
    vault.write((db) => draftMissing(db, classId, clock.now()), SHEET),
  );
  answer('conference:refresh', ofStudent, (req) =>
    vault.write((db) => refreshSheet(db, req.studentId, clock.now()), SHEET),
  );
  answer('conference:save', ofStudent.extend({ content }), (req) =>
    vault.write((db) => saveSheet(db, req.studentId, req.content, clock.now()), SHEET),
  );
  answer('conference:setApproved', ofStudent.extend({ approved: z.boolean() }), (req) =>
    vault.write((db) => setApproved(db, req.studentId, req.approved, clock.now()), SHEET),
  );
  answer(
    'conference:print',
    z.strictObject({ studentIds: z.array(studentId), to: z.enum(['printer', 'file']) }),
    async ({ studentIds, to }) => {
      const sheets = vault.read((db) => approvedSheets(db, studentIds));
      const printed: PrintedSheet[] = [];
      for (const { samples, ...sheet } of sheets) {
        const thumbs: PrintedSheet['thumbs'] = [];
        for (const { id, title } of samples) {
          thumbs.push({ title, jpegBase64: (await readThumb(ctx, id))?.toString('base64') ?? '' });
        }
        printed.push({ ...sheet, thumbs });
      }
      return printer.output(sheetDocument(printed, localDate(clock.now())), to);
    },
  );
}
