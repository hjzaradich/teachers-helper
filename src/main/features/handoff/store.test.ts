import { beforeEach, describe, expect, it } from 'vitest';
import type { Ask } from '../../../shared/contract/handoff';
import { sampleLab } from '../../handoff/fixtures';
import { forClaude, requestSchema } from '../../handoff/formats';
import { labDraftJob, type LabDraftInput } from '../../handoff/lab-draft';
import { PlainError } from '../../plain-error';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import {
  addDraft,
  addJob,
  batchJobs,
  bringBackDraft,
  changeJob,
  decideDraft,
  deleteOldBatches,
  draftsOfJob,
  getDraft,
  getJob,
  handoffLists,
  listBatches,
  listDrafts,
  makeBatch,
  markCleared,
  markJob,
  markRead,
  markWritten,
  newJobId,
  putBack,
  removeJob,
  replaceDraft,
  saveDraft,
  setDraftUnit,
  waitingDrafts,
} from './store';

const now = new Date(2027, 0, 6, 9);
const later = new Date(2027, 0, 6, 10);
const input: LabDraftInput = {
  unit: 'Enzymes', idea: 'Foam', classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
  equipment: [], budgetPerGroup: null, notes: '',
};
let db: Db;

beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  db.run(`
    INSERT INTO course(id, name, folder, position) VALUES('c', 'Biology', 'Biology', 0);
    INSERT INTO unit(id, course_id, name, folder, position) VALUES('u', 'c', 'Enzymes', 'Enzymes', 0);
  `);
});

const ask = (unitId: string | null = 'u'): Ask => ({ type: 'lab-draft', unitId, input });
function add(title = 'Foam lab', unitId: string | null = 'u'): string {
  const job = labDraftJob(newJobId(), title, input);
  return addJob(db, { ask: ask(unitId), job, files: [] }, now);
}
/** One job that is sent. */
function sent(title?: string, unitId?: string | null): { job: string; batch: string } {
  const job = add(title, unitId);
  return { job, batch: makeBatch(db, [job], now) };
}
const receive = (jobId: string, title = 'Foam and temperature', at = now) =>
  addDraft(db, { jobId, content: { ...sampleLab(), title }, note: 'Look at step 2.' }, at);
const ids = (rows: { id: string }[]) => rows.map(({ id }) => id);

describe('jobs', () => {
  it('go from the outbox to sent to answered', () => {
    const id = add();
    expect(handoffLists(db)).toEqual({
      outbox: [{ id, type: 'lab-draft', title: 'Foam lab', unitName: 'Enzymes', createdAt: now.toISOString(), sentAt: null, state: 'outbox', reason: '' }],
      sent: [],
      failed: [],
    });
    const batch = makeBatch(db, [id], later);
    const waiting = handoffLists(db);
    expect(waiting.outbox).toEqual([]);
    expect(waiting.sent).toMatchObject([{ id: batch, sentAt: later.toISOString(), partlyAnswered: false, jobs: [{ id, state: 'sent', sentAt: later.toISOString() }] }]);
    markJob(db, id, 'answered');
    expect(handoffLists(db)).toEqual({ outbox: [], sent: [], failed: [] });
    expect(getJob(db, id)).toMatchObject({ state: 'answered', batchId: batch });
  });

  it('are kept as they were asked for', () => {
    const id = add();
    expect(getJob(db, id)).toMatchObject({ ask: ask(), job: labDraftJob(id, 'Foam lab', input), files: [] });
  });

  it('can be changed only while they are in the outbox', () => {
    const id = add();
    const change = { ask: ask(null), job: labDraftJob(id, 'Other lab', input), files: [{ name: 'a.pdf', materialId: 'm' }] };
    changeJob(db, id, change);
    expect(getJob(db, id)).toMatchObject({ title: 'Other lab', unitId: null, ...change });
    makeBatch(db, [id], now);
    expect(() => changeJob(db, id, change)).toThrow(PlainError);
  });

  it('of a unit that is gone are refused in words', () => {
    expect(() => add('Foam lab', 'gone')).toThrow('That unit is no longer there. Choose another one.');
  });

  it('are deleted from the outbox, and only closed once they were sent', () => {
    const draft = add();
    removeJob(db, draft);
    expect(() => getJob(db, draft)).toThrow('That request is no longer there.');
    const { job } = sent();
    markJob(db, job, 'failed', 'The idea is too thin.');
    expect(handoffLists(db).failed).toMatchObject([{ id: job, state: 'failed', reason: 'The idea is too thin.' }]);
    removeJob(db, job);
    expect(getJob(db, job)).toMatchObject({ state: 'closed' });
    expect(handoffLists(db).failed).toEqual([]);
  });

  it('with an answer are not removed, because their draft needs them', () => {
    const { job } = sent();
    markJob(db, job, 'answered');
    expect(() => removeJob(db, job)).toThrow(PlainError);
  });
});

describe('batches', () => {
  it('have an id, and jobs, that a request takes', () => {
    const jobs = [add('One'), add('Two')];
    const batchId = makeBatch(db, jobs, now);
    expect(batchId).toMatch(/^2027-01-06-[a-z0-9]{8}$/);
    const request = {
      format: 'teachers-helper/request', version: 1, forClaude: forClaude(batchId), batchId,
      createdAt: now.toISOString(), jobs: batchJobs(db, batchId),
    };
    expect(requestSchema.parse(request).jobs.map(({ id }) => id)).toEqual(jobs);
  });

  it('take only jobs in the outbox, and leave nothing behind otherwise', () => {
    const { job } = sent();
    const other = add();
    expect(() => db.transaction(() => makeBatch(db, [other, job], now))).toThrow(PlainError);
    expect(() => makeBatch(db, [], now)).toThrow(PlainError);
    expect(() => makeBatch(db, Array.from({ length: 51 }, () => add()), now)).toThrow('50');
    expect(listBatches(db)).toHaveLength(1);
    expect(getJob(db, other).state).toBe('outbox');
  });

  it('remember when they were written, read and cleared', () => {
    const { batch } = sent();
    expect(listBatches(db)).toEqual([{ id: batch, writtenAt: null, readSha: null, clearedAt: null, waiting: true, finished: false }]);
    markWritten(db, batch, now);
    markRead(db, batch, 'abc');
    markCleared(db, batch, later);
    expect(listBatches(db)).toMatchObject([{ writtenAt: now.toISOString(), readSha: 'abc', clearedAt: later.toISOString() }]);
  });

  it('say that they are partly answered once a result was read and a job still waits', () => {
    const [one, two] = [add('One'), add('Two')];
    const batch = makeBatch(db, [one, two], now);
    markRead(db, batch, 'abc');
    markJob(db, one, 'answered');
    expect(handoffLists(db).sent).toMatchObject([{ partlyAnswered: true, jobs: [{ id: two }] }]);
  });

  it('go back to the outbox with the reason, which the next send takes away', () => {
    const { job, batch } = sent();
    putBack(db, batch, 'The disk is full.');
    expect(listBatches(db)).toEqual([]);
    expect(handoffLists(db).outbox).toMatchObject([{ id: job, reason: 'The disk is full.', sentAt: null }]);
    makeBatch(db, [job], now);
    expect(getJob(db, job).reason).toBe('');
  });

  it('do not bring back a job she has given up on', () => {
    const [one, two] = [add('One'), add('Two')];
    const batch = makeBatch(db, [one, two], now);
    removeJob(db, one);
    putBack(db, batch, 'The disk is full.');
    expect(ids(handoffLists(db).outbox)).toEqual([two]);
    expect(() => getJob(db, one)).toThrow(PlainError);
  });

  it('never go back once they were written', () => {
    const { batch } = sent();
    markWritten(db, batch, now);
    expect(() => putBack(db, batch, 'x')).toThrow();
    expect(listBatches(db)).toHaveLength(1);
  });

  it('are finished when each job is closed, or answered with no draft waiting', () => {
    const [one, two] = [add('One'), add('Two')];
    makeBatch(db, [one, two], now);
    const state = () => listBatches(db).map(({ waiting, finished }) => ({ waiting, finished }));
    markJob(db, one, 'answered');
    const draft = receive(one);
    markJob(db, two, 'failed', 'No.');
    expect(state()).toEqual([{ waiting: false, finished: false }]);
    removeJob(db, two);
    expect(state()).toEqual([{ waiting: false, finished: false }]);
    decideDraft(db, draft, { state: 'discarded' }, now);
    expect(state()).toEqual([{ waiting: false, finished: true }]);
  });

  it('are deleted with their drafts when the last was decided before a day, and no others', () => {
    const old = sent('Old');
    const open = sent('Open');
    const fresh = sent('Fresh');
    for (const { job } of [old, open, fresh]) markJob(db, job, 'answered');
    decideDraft(db, receive(old.job), { state: 'discarded' }, now);
    receive(open.job);
    decideDraft(db, receive(fresh.job), { state: 'discarded' }, later);
    const inOutbox = add();
    deleteOldBatches(db, later);
    expect(ids(listBatches(db)).sort()).toEqual([open.batch, fresh.batch].sort());
    expect(() => getJob(db, old.job)).toThrow(PlainError);
    expect(listDrafts(db)).toHaveLength(2);
    expect(getJob(db, inOutbox).state).toBe('outbox');
  });

  it('of an app that never sent them are unknown', () => expect(batchJobs(db, '2027-01-06-k3f9x2ab')).toBeNull());
});

describe('drafts', () => {
  it('arrive waiting, with the type and unit of their job', () => {
    const id = receive(sent().job);
    const info = { id, type: 'lab-draft', title: 'Foam and temperature', unitName: 'Enzymes', receivedAt: now.toISOString(), state: 'waiting' };
    expect(listDrafts(db)).toEqual([info]);
    expect(getDraft(db, id)).toEqual({
      ...info, unitId: 'u', content: sampleLab(), leftOut: [], note: 'Look at step 2.', edited: false, becameId: null,
    });
    expect(waitingDrafts(db)).toBe(1);
  });

  it('are listed with the newest first', () => {
    const { job } = sent();
    const first = receive(job);
    const second = receive(job, 'Second', later);
    expect(ids(listDrafts(db))).toEqual([second, first]);
  });

  it('keep what came beside her edits, also edits that do not fit', () => {
    const { job } = sent();
    const id = receive(job);
    saveDraft(db, id, { content: { ...sampleLab(), title: 'Mine' }, leftOut: [] });
    expect(getDraft(db, id)).toMatchObject({ title: 'Mine', edited: true });
    saveDraft(db, id, { content: { title: '' }, leftOut: [] });
    expect(getDraft(db, id)).toMatchObject({ title: 'Mine', content: { title: '' } });
    expect(draftsOfJob(db, job)).toEqual([{ id, state: 'waiting', received: sampleLab(), edited: true }]);
    saveDraft(db, id, { content: sampleLab(), leftOut: ['hooks.2'] });
    expect(getDraft(db, id)).toMatchObject({ leftOut: ['hooks.2'], edited: true });
    saveDraft(db, id, { content: sampleLab(), leftOut: [] });
    expect(getDraft(db, id).edited).toBe(false);
  });

  it('that are replaced are no longer listed, counted, read, saved or decided', () => {
    const { job } = sent();
    const id = receive(job);
    replaceDraft(db, id, now);
    expect([listDrafts(db), waitingDrafts(db)]).toEqual([[], 0]);
    const newer = 'Claude has sent a newer version of this draft.';
    expect(() => getDraft(db, id)).toThrow(newer);
    expect(() => saveDraft(db, id, { content: {}, leftOut: [] })).toThrow(newer);
    expect(() => decideDraft(db, id, { state: 'approved', becameId: 'l' }, now)).toThrow(newer);
    expect(() => bringBackDraft(db, id)).toThrow(newer);
    expect(draftsOfJob(db, job)).toMatchObject([{ id, state: 'replaced' }]);
  });

  it('are decided once, and only a discarded one comes back', () => {
    const { job } = sent();
    const [approved, discarded] = [receive(job), receive(job)];
    decideDraft(db, approved, { state: 'approved', becameId: 'lab-1' }, later);
    decideDraft(db, discarded, { state: 'discarded' }, later);
    expect(waitingDrafts(db)).toBe(0);
    expect(getDraft(db, approved)).toMatchObject({ state: 'approved', becameId: 'lab-1' });
    for (const id of [approved, discarded]) {
      expect(() => decideDraft(db, id, { state: 'approved', becameId: 'lab-2' }, later)).toThrow(PlainError);
      expect(() => saveDraft(db, id, { content: {}, leftOut: [] })).toThrow(PlainError);
      expect(() => replaceDraft(db, id, later)).toThrow(PlainError);
    }
    expect(() => bringBackDraft(db, approved)).toThrow(PlainError);
    bringBackDraft(db, discarded);
    expect(getDraft(db, discarded).state).toBe('waiting');
    expect(db.all('SELECT decided_at FROM claude_draft WHERE id = ?', [discarded])).toEqual([{ decided_at: null }]);
  });

  it('can move to another unit or to none, but not to one that is gone', () => {
    const id = receive(sent('Foam lab', null).job);
    setDraftUnit(db, id, 'u');
    expect(getDraft(db, id)).toMatchObject({ unitId: 'u', unitName: 'Enzymes' });
    expect(() => setDraftUnit(db, id, 'gone')).toThrow('That unit is no longer there. Choose another one.');
    setDraftUnit(db, id, null);
    expect(getDraft(db, id)).toMatchObject({ unitId: null, unitName: null });
  });

  it('that are not there are said to be gone', () => {
    expect(() => getDraft(db, 'x')).toThrow('That draft is no longer there.');
  });
});

it('keeps jobs, drafts, outlines and question sets when their unit is deleted', () => {
  const waiting = add();
  const { job } = sent();
  const draft = receive(job);
  for (const table of ['lesson_outline', 'question_set']) {
    db.run(`INSERT INTO ${table}(id, unit_id, title, content, created_at, updated_at) VALUES('p', 'u', 'Osmosis', '{}', '', '')`);
  }
  db.run('DELETE FROM unit');
  expect(getJob(db, waiting)).toMatchObject({ unitId: null, ask: { unitId: null } });
  expect(getJob(db, job).unitId).toBeNull();
  expect(getDraft(db, draft)).toMatchObject({ unitId: null, unitName: null });
  for (const table of ['lesson_outline', 'question_set']) {
    expect(db.all(`SELECT id, unit_id FROM ${table}`)).toEqual([{ id: 'p', unit_id: null }]);
  }
  // A draft of a job whose unit has gone since has none either.
  expect(getDraft(db, receive(job)).unitId).toBeNull();
});
