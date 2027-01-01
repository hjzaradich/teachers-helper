import type { JobTypeName } from '../../../shared/contract/handoff';
import { JOB_TYPES } from '../../handoff/job-types';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';
import type { FeatureContext } from '../context';
import { planApprovers } from '../plans/approve';
import { labApprover } from './approve-lab';
import { rubricApprover } from './approve-rubric';
import { HANDOFF_TABLES } from './engine';
import { assertWaiting, decideDraft, getDraft } from './store';
import type { HandoffParts } from '.';

/** What approving one kind of draft does. Each is in a file of the feature that the draft becomes a part of. */
export interface Approver {
  /** The tables that `approve` writes to, so that screens which show them ask again. */
  tables: string[];
  /** Writes a file, before and outside the transaction. What it gives goes to `approve` as `prepared`. */
  prepare?(o: { content: unknown; unitId: string | null }): Promise<unknown>;
  /** Gives the id of what the draft became. Runs inside the transaction that marks the draft as approved. */
  approve(o: {
    db: Db;
    /** It has been through the schema of its type. */
    content: unknown;
    leftOut: string[];
    unitId: string | null;
    prepared: unknown;
    now: Date;
  }): string;
}

export type Approvers = Record<JobTypeName, Approver>;

export const approversWith = (parts: HandoffParts): Approvers => ({
  'lab-draft': labApprover(parts),
  'rubric-draft': rubricApprover(parts),
  ...planApprovers(parts),
});

/**
 * Makes the function that approves a draft. It does one at a time for each draft, so that two presses give one
 * result, and calls `decided` after each.
 */
export function makeApprove(
  { vault, clock }: Pick<FeatureContext, 'vault' | 'clock'>,
  approvers: Approvers,
  decided: () => void,
): (id: string) => Promise<{ becameId: string }> {
  const running = new Map<string, Promise<unknown>>();

  const approve = async (id: string) => {
    // Refuses a draft that is decided or replaced, before any file is written for it.
    const look = () =>
      vault.read((db) => {
        assertWaiting(db, id);
        return getDraft(db, id);
      });
    const { type, content, leftOut, unitId } = look();
    const fit = JOB_TYPES[type].output.safeParse(content);
    if (!fit.success) {
      throw new PlainError('Something in this draft is missing or too long. Put that right, then approve it again.');
    }
    const approver = approvers[type];
    const prepared = await approver.prepare?.({ content: fit.data, unitId });
    const now = look();
    if (JSON.stringify([now.content, now.leftOut, now.unitId]) !== JSON.stringify([content, leftOut, unitId])) {
      throw new PlainError('This draft was changed while it was being approved. Approve it again.');
    }
    const becameId = vault.write(
      (db) => {
        const became = approver.approve({ db, content: fit.data, leftOut, unitId, prepared, now: clock.now() });
        decideDraft(db, id, { state: 'approved', becameId: became }, clock.now());
        return became;
      },
      [...HANDOFF_TABLES, ...approver.tables],
    );
    decided();
    return { becameId };
  };

  return (id) => {
    const before = running.get(id) ?? Promise.resolve();
    const mine = before.catch(() => {}).then(() => approve(id));
    running.set(id, mine);
    const done = () => {
      if (running.get(id) === mine) running.delete(id);
    };
    mine.then(done, done);
    return mine;
  };
}
