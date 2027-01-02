import { z } from 'zod';
import type { HandoffJob } from '../../handoff/formats';
import { JOB_TYPES, type JobTypeName } from '../../handoff/job-types';
import { pastedResult } from '../../handoff/read-result';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import type { FeatureContext } from '../context';
import { chooseAnswer, readAnswer } from './answer-file';
import { approversWith, makeApprove } from './approve';
import { arrivalNotice } from './arrivals';
import type { HandoffEngine } from './engine';
import { bringBackDraft, decideDraft, getDraft, jobOfDraft, listDrafts, saveDraft, setDraftUnit } from './store';
import type { HandoffParts } from '.';

// What she does with an answer: brings it in, reads it, changes it and decides about it.

const UNLOCKED = { requiresUnlocked: true };
const DRAFT = ['claude_draft'];

const idSchema = z.string().min(1).max(100);
const draftSchema = z.strictObject({ id: idSchema });

export function registerDrafts(context: FeatureContext, parts: HandoffParts, engine: HandoffEngine): void {
  const { vault, clock } = context;
  // Once for an answer, however many drafts are in it.
  engine.onArrival(arrivalNotice(context));
  const approveDraft = makeApprove({ vault, clock }, approversWith(parts), () => engine.changed());

  handle(
    'handoff:importFile',
    z.void(),
    async (_, event) => {
      const path = await chooseAnswer(event.sender);
      if (path === null) return { added: 0, message: null };
      const bytes = await readAnswer(path);
      // It can be locked while she is choosing.
      if (vault.state() !== 'unlocked') throw new PlainError("Teacher's Helper is locked.");
      return engine.take(bytes);
    },
    UNLOCKED,
  );
  // No limit here: a text that is too long must be told so in words, which reading it does.
  handle('handoff:importText', z.strictObject({ text: z.string() }), ({ text }) => engine.take(pastedResult(text)), UNLOCKED);

  handle('drafts:list', z.void(), () => vault.read(listDrafts), UNLOCKED);
  handle(
    'drafts:get',
    draftSchema,
    ({ id }) =>
      vault.read((db) => {
        const draft = getDraft(db, id);
        return { ...draft, lookAt: lookAt(db, id, draft) };
      }),
    UNLOCKED,
  );
  handle(
    'drafts:save',
    // An edit may leave a draft unfit for its schema. It is kept, and approving it says what is missing.
    draftSchema.extend({ content: z.json(), leftOut: z.array(z.string().max(100)).max(100) }),
    ({ id, content, leftOut }) => {
      vault.write((db) => saveDraft(db, id, { content, leftOut }), DRAFT);
      return { lookAt: vault.read((db) => lookAt(db, id, getDraft(db, id))) };
    },
    UNLOCKED,
  );
  handle(
    'drafts:setUnit',
    draftSchema.extend({ unitId: idSchema.nullable() }),
    ({ id, unitId }) => vault.write((db) => setDraftUnit(db, id, unitId), DRAFT),
    UNLOCKED,
  );
  handle('drafts:approve', draftSchema, ({ id }) => approveDraft(id), UNLOCKED);
  handle(
    'drafts:discard',
    draftSchema,
    ({ id }) => {
      vault.write((db) => decideDraft(db, id, { state: 'discarded' }, clock.now()), DRAFT);
      engine.changed();
    },
    UNLOCKED,
  );
  handle(
    'drafts:bringBack',
    draftSchema,
    ({ id }) => {
      vault.write((db) => bringBackDraft(db, id), DRAFT);
      engine.changed();
    },
    UNLOCKED,
  );
}

/** What deserves a second look. Nothing while an edit has left the draft unfit for its schema. */
function lookAt(db: Db, id: string, { type, content }: { type: JobTypeName; content: unknown }): string[] {
  if (!JOB_TYPES[type].output.safeParse(content).success) return [];
  const job: HandoffJob = jobOfDraft(db, id);
  return JOB_TYPES[type].read(job, content).lookAt;
}
