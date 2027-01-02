// What she does with a draft, through the channels.
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ask, Draft } from '../../../shared/contract/handoff';
import { generateRecoveryCode } from '../../crypto/recovery-code';
import { total } from '../../../shared/grading/percent';
import { rubricDraftSchema, type RubricDraft } from '../../../shared/draft-formats';
import { sampleLab, sampleResult } from '../../handoff/fixtures';
import { labDraftJob } from '../../handoff/lab-draft';
import { sampleAnswer, sampleRequests } from '../../handoff/samples';
import { configureIpc } from '../../ipc/register';
import { resolvePaths } from '../../paths';
import { PlainError } from '../../plain-error';
import { Vault } from '../../vault/vault';
import type { FeatureContext } from '../context';
import { getRubric, listRubrics } from '../grading/rubrics';
import { addClaudeLab, getLab, listLabs } from '../labs/labs';
import { makeApprove, type Approver } from './approve';
import { rubricApprover } from './approve-rubric';
import { addDraft, addJob, decideDraft, getDraft, listBatches, makeBatch, markJob, newJobId, saveDraft, jobOfDraft } from './store';
import { registerHandoff, type HandoffParts } from '.';

type Listener = (event: unknown, payload: unknown) => Promise<unknown>;
const { listeners, picks } = vi.hoisted(() => ({
  listeners: new Map<string, Listener>(),
  picks: { next: async (): Promise<string[]> => [] },
}));
vi.mock('electron', () => ({
  app: { isPackaged: true, on: () => {} },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  dialog: { showOpenDialog: async () => picks.next().then((filePaths) => ({ canceled: filePaths.length === 0, filePaths })) },
  ipcMain: { handle: (channel: string, listener: Listener) => listeners.set(channel, listener) },
}));

const now = new Date(2027, 0, 6, 9);
const NEWER = 'Claude has sent a newer version of this draft.';
const input = {
  unit: 'Enzymes', idea: 'Foam', classMinutes: 50, periods: 1, groupsPerSection: 8, studentsPerGroup: 4,
  equipment: [], budgetPerGroup: null, notes: '',
};

let root: string;
let vault: Vault;
let changed: string[][];
const ask = (channel: string, payload?: unknown) =>
  listeners.get(channel)!({ senderFrame: { url: 'app://bundle/index.html' } }, payload);
const read = async (id: string) => ((await ask('drafts:get', { id })) as { value: Draft }).value;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'th-drafts-'));
  const handoffDir = join(root, 'hand-off');
  mkdirSync(handoffDir);
  vault = new Vault(resolvePaths(join(root, 'user'), join(root, 'documents')), { kdf: { name: 'scrypt', N: 1024, r: 8, p: 1 } });
  configureIpc({ isUnlocked: () => vault.state() === 'unlocked' });
  const context: Partial<FeatureContext> = {
    vault, clock: { now: () => now }, onDay: () => {},
    settings: { get: () => ({ handoffDir }), onChange: () => {} } as unknown as FeatureContext['settings'],
  };
  registerHandoff(context as FeatureContext, { addClaudeLab } as HandoffParts);
  await vault.create('correct horse', generateRecoveryCode());
  changed = [];
  vault.on('changed', (tables) => changed.push(tables));
});
afterEach(async () => {
  await vault.lock();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const write = <T>(fn: Parameters<typeof vault.write<T>>[0]) => vault.write(fn, []);
function sent(): string {
  const form: Ask = { type: 'lab-draft', unitId: null, input };
  return write((db) => {
    const id = addJob(db, { ask: form, job: labDraftJob(newJobId(), 'Foam lab', input), files: [] }, now);
    makeBatch(db, [id], join(root, 'hand-off'), now);
    markJob(db, id, 'answered', now);
    return id;
  });
}
const receive = (jobId = sent(), title = 'Foam and temperature', replaces?: string) =>
  write((db) => addDraft(db, { jobId, content: { ...sampleLab(), title }, note: '', replaces }, now));
const labs = () => vault.read(listLabs);

it('approves a lab into the lab kit, as one that nobody has checked', async () => {
  const id = receive();
  const answer = (await ask('drafts:approve', { id })) as { ok: true; value: { becameId: string } };
  expect(answer).toEqual({ ok: true, value: { becameId: labs()[0]!.id } });
  expect(vault.read((db) => getLab(db, answer.value.becameId))).toMatchObject({ source: 'claude', verified: false, content: sampleLab() });
  expect(await read(id)).toMatchObject({ state: 'approved', becameId: answer.value.becameId });
  expect(changed.flat()).toEqual(expect.arrayContaining(['lab', 'claude_draft']));
  await vi.waitFor(() => expect(vault.read(listBatches)[0]!.clearedAt).not.toBeNull());
});

it('approves once, however often she presses', async () => {
  const id = receive();
  const all = await Promise.all([1, 2, 3].map(() => ask('drafts:approve', { id })));
  expect(all.filter((one) => (one as { ok: boolean }).ok)).toHaveLength(1);
  expect(all[1]).toEqual({ ok: false, message: 'You have approved this draft already.' });
  expect(labs()).toHaveLength(1);
});

it('reads a replaced draft, and neither saves, approves nor discards it', async () => {
  const jobId = sent();
  const first = receive(jobId);
  const second = receive(jobId, 'Second', first);
  expect(await read(first)).toMatchObject({ state: 'replaced', newerId: second, content: sampleLab() });
  for (const [channel, more] of [['approve', {}], ['discard', {}], ['bringBack', {}], ['setUnit', { unitId: null }], ['save', { content: {}, leftOut: [] }]] as const) {
    expect(await ask(`drafts:${channel}`, { id: first, ...more }), channel).toEqual({ ok: false, message: NEWER });
  }
  expect(labs()).toEqual([]);
});

it('keeps an edit that leaves the draft unfit, and does not approve it', async () => {
  const id = receive();
  expect(await ask('drafts:save', { id, content: { ...sampleLab(), title: '' }, leftOut: [] })).toEqual({ ok: true, value: { lookAt: [] } });
  expect(await read(id)).toMatchObject({ content: { title: '' }, edited: true, title: 'Foam and temperature' });
  expect(await ask('drafts:approve', { id })).toEqual({ ok: false, message: expect.stringContaining('missing') as string });
  expect(await read(id)).toMatchObject({ state: 'waiting' });
  expect(labs()).toEqual([]);
});

it('does not approve a discarded draft until it is brought back', async () => {
  const id = receive();
  expect(await ask('drafts:discard', { id })).toMatchObject({ ok: true });
  expect(await ask('drafts:approve', { id })).toMatchObject({ ok: false, message: expect.stringContaining('Bring it back') as string });
  expect(await ask('drafts:bringBack', { id })).toMatchObject({ ok: true });
  expect(await ask('drafts:approve', { id })).toMatchObject({ ok: true });
});

it('takes a pasted answer', async () => {
  const jobId = sent();
  const batchId = vault.read(listBatches)[0]!.id;
  const text = JSON.stringify(sampleResult(batchId, jobId));
  expect(await ask('handoff:importText', { text: `Here it is:\n\`\`\`json\n${text}\n\`\`\`` })).toEqual({ ok: true, value: { added: 1, message: null } });
  expect(await ask('handoff:importText', { text })).toEqual({ ok: true, value: { added: 0, message: 'You have this answer already.' } });
  expect(await ask('handoff:importText', { text: 'Hello' })).toMatchObject({ ok: false, message: expect.stringContaining('not an answer') as string });
});

describe('a file that she chooses', () => {
  const choose = (name: string, content?: string) => {
    const file = join(root, name);
    if (content !== undefined) writeFileSync(file, content);
    picks.next = async () => [file];
    return file;
  };
  const answer = () => {
    const jobId = sent();
    return JSON.stringify(sampleResult(vault.read(listBatches)[0]!.id, jobId));
  };

  it('is taken in, and nothing happens if she chooses none', async () => {
    choose('result.json', answer());
    expect(await ask('handoff:importFile')).toEqual({ ok: true, value: { added: 1, message: null } });
    picks.next = async () => [];
    expect(await ask('handoff:importFile')).toEqual({ ok: true, value: { added: 0, message: null } });
  });

  it('is refused in the same words as a pasted one', async () => {
    for (const text of ['Hello', '{}', answer().replace('"version":1', '"version":2'), answer().replace(/"batchId":"[^"]+"/, '"batchId":"2027-01-01-aaaaaaaa"')]) {
      choose('other.json', text);
      const refused = await ask('handoff:importFile');
      expect(refused).toMatchObject({ ok: false });
      expect(refused).toEqual(await ask('handoff:importText', { text }));
    }
  });

  it('is not read to its end if it is far too big', async () => {
    truncateSync(choose('huge.json', ''), 3_000_000_000); // takes no room on the disk
    expect(await ask('handoff:importFile')).toEqual({ ok: false, message: 'This is too big to be an answer from Claude.' });
  });

  it('says that it cannot be read, and tells nobody its name', async () => {
    const folder = join(root, 'Secret folder');
    mkdirSync(folder);
    for (const path of [join(root, 'Secret gone.json'), folder]) {
      picks.next = async () => [path];
      const refused = (await ask('handoff:importFile')) as { ok: boolean; message: string };
      expect(refused).toMatchObject({ ok: false, message: expect.stringContaining('could not be read') as string });
      expect(JSON.stringify([refused, vi.mocked(console.error).mock.calls])).not.toContain('Secret');
    }
  });

  it('is not taken in after a lock that came while she was choosing', async () => {
    const file = choose('result.json', answer());
    picks.next = async () => {
      await vault.lock();
      return [file];
    };
    expect(await ask('handoff:importFile')).toEqual({ ok: false, message: "Teacher's Helper is locked." });
  });
});

it('names what is missing in a lab, whatever the draft holds', async () => {
  const id = receive();
  for (const [content, said] of [
    [{ ...sampleLab(), title: '' }, /title is missing/],
    [{ ...sampleLab(), title: '  ' }, /title is missing/],
    [{ ...sampleLab(), title: 'x'.repeat(201) }, /title is too long/],
    [{ ...sampleLab(), title: 7 }, /title is missing/],
    [null, /title is missing/],
    [[], /title is missing/],
    ['text', /title is missing/],
    [{ title: 'Foam' }, /^Something in this draft is missing/],
  ] as const) {
    expect(await ask('drafts:save', { id, content, leftOut: [] })).toMatchObject({ ok: true });
    expect(await ask('drafts:approve', { id })).toEqual({ ok: false, message: expect.stringMatching(said) as string });
  }
  expect(labs()).toEqual([]);
});

it.each(['lesson-outline', 'slide-deck', 'question-set'] as const)('says that approving a %s is not ready, and keeps it', async (type) => {
  const job = sampleRequests()[type]!.jobs[0]!;
  const [done] = sampleAnswer(type)!.jobs;
  const id = write((db) => {
    addJob(db, { ask: { type, unitId: null } as Ask, job, files: [] }, now);
    makeBatch(db, [job.id], root, now);
    markJob(db, job.id, 'answered', now);
    return addDraft(db, { jobId: job.id, content: done!.status === 'done' ? done!.output : null, note: '' }, now);
  });
  expect(await ask('drafts:approve', { id })).toEqual({ ok: false, message: 'This is not ready yet.' });
  expect(await read(id)).toMatchObject({ state: 'waiting' });
});

describe('a rubric', () => {
  const output = () => structuredClone((sampleAnswer('rubric-draft')!.jobs[0] as unknown as { output: RubricDraft }).output);
  const receiveRubric = () => {
    const job = sampleRequests()['rubric-draft']!.jobs[0]!;
    return write((db) => {
      addJob(db, { ask: { type: 'rubric-draft', unitId: null } as Ask, job, files: [] }, now);
      makeBatch(db, [job.id], root, now);
      markJob(db, job.id, 'answered', now);
      return addDraft(db, { jobId: job.id, content: output(), note: '' }, now);
    });
  };
  const save = (id: string, content: unknown) => ask('drafts:save', { id, content: content as never, leftOut: [] });
  const rubrics = () => vault.read(listRubrics);
  const approved = async (id: string) => {
    const answer = (await ask('drafts:approve', { id })) as { ok: true; value: { becameId: string } };
    expect(answer).toMatchObject({ ok: true });
    return vault.read((db) => getRubric(db, answer.value.becameId)).rubric;
  };

  it('becomes a rubric of her own, which scores as worked out by hand', async () => {
    const id = receiveRubric();
    const rubric = await approved(id);
    expect(rubric).toMatchObject({ title: 'Cell membrane model project', draft: false });
    expect(rubrics()).toHaveLength(1);
    expect(await read(id)).toMatchObject({ state: 'approved', becameId: rubric.id });
    expect(changed.flat()).toEqual(expect.arrayContaining(['rubric', 'criterion', 'level', 'claude_draft']));
    // Which level of each of the six criteria, counted from the top. The levels are worth 8, 6, 3, 0 and 4, 3, 1, 0.
    const percent = (levels: number[]) =>
      total(rubric.criteria, Object.fromEntries(rubric.criteria.map((c, i) => [c.id, c.levels[levels[i]!]!.id])));
    expect(percent([0, 0, 0, 0, 0, 0])).toEqual({ points: 40, outOf: 40, percent: 100 });
    expect(percent([1, 0, 1, 2, 1, 0])).toEqual({ points: 30, outOf: 40, percent: 75 }); // 6+8+3+3+6+4
    expect(percent([2, 3, 2, 1, 2, 1])).toEqual({ points: 16, outOf: 40, percent: 40 }); // 3+0+1+6+3+3
  });

  it('counts a changed weight', async () => {
    const id = receiveRubric();
    const content = output();
    content.criteria[0]!.weight = 2;
    await save(id, content);
    const rubric = await approved(id);
    const levels = [2, 0, 0, 0, 0, 0];
    const chosen = Object.fromEntries(rubric.criteria.map((c, i) => [c.id, c.levels[levels[i]!]!.id]));
    expect(total(rubric.criteria, chosen)).toEqual({ points: 38, outOf: 48, percent: 79.2 }); // 2×3+8+4+8+8+4
  });

  it('has the limits of the draft format, each of them and one beyond it', () => {
    const { missing } = rubricApprover({} as HandoffParts);
    const level = { points: 1, description: 'Done.' };
    const criterion = { name: 'Model', weight: 1, levels: [level, level], basis: '' };
    /** `criteria` and `levels` say how many there are. */
    interface Change { title?: string; criteria?: number; levels?: number; name?: string; weight?: number; points?: number; description?: string }
    const of = (change: Change) => {
      const { title = 'Cell model', criteria = 1, levels = 2, name = criterion.name, weight = 1 } = change;
      const { points = level.points, description = level.description } = change;
      const its = Array.from({ length: levels }, () => ({ points, description }));
      return { title, criteria: Array.from({ length: criteria }, () => ({ name, weight, levels: its, basis: '' })) };
    };
    const x = (length: number) => 'x'.repeat(length);
    for (const [at, beyond] of [
      [{ title: x(1) }, { title: '' }],
      [{ title: x(200) }, { title: x(201) }],
      [{ criteria: 1 }, { criteria: 0 }],
      [{ criteria: 12 }, { criteria: 13 }],
      [{ name: x(1) }, { name: '' }],
      [{ name: x(200) }, { name: x(201) }],
      [{ weight: 0.001 }, { weight: 0 }],
      [{ weight: 10 }, { weight: 10.001 }],
      [{ levels: 2 }, { levels: 1 }],
      [{ levels: 6 }, { levels: 7 }],
      [{ points: 0 }, { points: -1 }],
      [{ points: 100 }, { points: 101 }],
      [{ points: 2 }, { points: 2.5 }],
      [{ description: x(1) }, { description: '' }],
      [{ description: x(1000) }, { description: x(1001) }],
    ] as [Change, Change][]) {
      expect([rubricDraftSchema.safeParse(of(at)).success, missing!(of(at))], JSON.stringify(at)).toEqual([true, null]);
      expect([rubricDraftSchema.safeParse(of(beyond)).success, missing!(of(beyond))], JSON.stringify(beyond)).toEqual([
        false,
        expect.any(String),
      ]);
    }
  });

  it('has its levels from most to fewest points, whatever their order was', async () => {
    const id = receiveRubric();
    const content = output();
    content.criteria[0]!.levels.reverse();
    await save(id, content);
    expect((await approved(id)).criteria[0]!.levels.map((level) => level.points)).toEqual([8, 6, 3, 0]);
  });

  it('is not approved with two levels of equal points', async () => {
    const id = receiveRubric();
    const content = output();
    content.criteria[1]!.levels[1]!.points = 8;
    await save(id, content);
    expect(await ask('drafts:approve', { id })).toEqual({
      ok: false,
      message: 'Two levels of “Model: crossing the membrane” are worth the same points. Change one first.',
    });
    expect(rubrics()).toEqual([]);
    expect(await read(id)).toMatchObject({ state: 'waiting' });
  });

  it('names what is missing and where, whatever the draft holds', async () => {
    const id = receiveRubric();
    // Loose, so that it can be broken in ways that the type forbids.
    interface Loose { title: string; criteria: { name: string; weight: unknown; levels: { points: unknown; description: string }[] }[] }
    const broken = (change: (rubric: Loose) => void) => {
      const content: Loose = output();
      change(content);
      return content;
    };
    for (const [content, said] of [
      [broken((r) => (r.title = ' ')), 'Give the rubric a title.'],
      [broken((r) => (r.title = 'x'.repeat(201))), 'The title is too long. Use at most 200 characters.'],
      [broken((r) => (r.criteria = [])), 'A rubric needs 1 to 12 criteria.'],
      [broken((r) => (r.criteria[1].name = '')), 'Name criterion 2.'],
      [broken((r) => (r.criteria[1].name = 'x'.repeat(201))), 'The name of criterion 2 is too long. Use at most 200 characters.'],
      [broken((r) => (r.criteria[2].weight = 'abc')), 'The weight of criterion 3 must be a number above 0, up to 10.'],
      [broken((r) => (r.criteria[0].levels[1].points = 'abc')), 'The points in criterion 1 must be numbers from 0 to 100.'],
      [broken((r) => (r.criteria[0].levels[1].points = 101)), 'The points in criterion 1 must be numbers from 0 to 100.'],
      [broken((r) => (r.criteria[0].levels[1].points = 2.5)), 'The points of level 2 in criterion 1 must be a whole number here. You can set half points under Rubrics once it is approved.'],
      [broken((r) => (r.criteria[0].levels[2].description = '  ')), 'Describe level 3 of criterion 1.'],
      [
        broken((r) => (r.criteria[0].levels[2].description = 'x'.repeat(1001))),
        'The description of level 3 in criterion 1 is too long. Use at most 1000 characters.',
      ],
      [broken((r) => (r.criteria[0].levels = [r.criteria[0].levels[0]])), 'Give criterion 1 2 to 6 levels.'],
      ...[null, [], 'text', {}, { title: 'Foam' }, { title: 'Foam', criteria: [null] }, { title: 'Foam', criteria: [{ name: 'a' }] }].map(
        (content) => [content, expect.any(String)] as const,
      ),
    ] as const) {
      await save(id, content);
      expect(await ask('drafts:approve', { id }), JSON.stringify(content)?.slice(0, 80)).toEqual({ ok: false, message: said });
    }
    expect(rubrics()).toEqual([]);
    expect(vi.mocked(console.error).mock.calls.join()).not.toContain('TypeError');
  });
});

describe('a kind that writes a file first', () => {
  let prepared: unknown[];
  let during: () => void | Promise<void>;
  let takenBack: unknown[];
  let inputs: unknown[];
  const approver: Approver = {
    tables: ['lab'],
    prepare: async ({ content }) => {
      prepared.push(content);
      await Promise.resolve();
      await during();
      return 'the file';
    },
    approve: ({ prepared: file, input }) => {
      inputs.push(input);
      return file as string;
    },
    takeBack: async (file) => void takenBack.push(file),
  };
  const approve = () => makeApprove({ vault, clock: { now: () => now } }, { 'lab-draft': approver } as Parameters<typeof makeApprove>[1], () => {});
  beforeEach(() => {
    prepared = [];
    takenBack = [];
    inputs = [];
    during = () => {};
  });

  it('is told what was sent with the job', async () => {
    const id = receive();
    await approve()(id);
    expect(inputs).toEqual([vault.read((db) => jobOfDraft(db, id)).input]);
  });

  it('writes one file for two presses', async () => {
    const id = receive();
    const approveDraft = approve();
    const both = await Promise.allSettled([approveDraft(id), approveDraft(id)]);
    expect(both).toMatchObject([{ status: 'fulfilled', value: { becameId: 'the file' } }, { status: 'rejected' }]);
    expect(prepared).toHaveLength(1);
    expect(takenBack).toEqual([]);
  });

  it('looks again before it approves', async () => {
    const jobId = sent();
    const id = receive(jobId);
    during = () => void receive(jobId, 'Second', id);
    await expect(approve()(id)).rejects.toThrow(NEWER);
    expect(vault.read((db) => getDraft(db, id)).state).toBe('replaced');
    expect(takenBack).toEqual(['the file']);
  });

  it('does not write for one that is decided already, or that changed meanwhile', async () => {
    const id = receive();
    during = () => write((db) => saveDraft(db, id, { content: { ...sampleLab(), title: 'Later' }, leftOut: [] }));
    await expect(approve()(id)).rejects.toThrow('changed');
    write((db) => decideDraft(db, id, { state: 'discarded' }, now));
    await expect(approve()(id)).rejects.toThrow(PlainError);
    expect(prepared).toHaveLength(1);
    expect(takenBack).toEqual(['the file']);
  });

  it('can be tried again after a failure, which leaves nothing to take back', async () => {
    const id = receive();
    const approveDraft = approve();
    during = () => { throw new PlainError('The folder is gone.'); };
    await expect(approveDraft(id)).rejects.toThrow('The folder is gone.');
    expect(takenBack).toEqual([]);
    during = () => {};
    await expect(approveDraft(id)).resolves.toEqual({ becameId: 'the file' });
  });

  it('takes the file back when the app was locked, or approving failed, and logs no words if that fails too', async () => {
    const id = receive();
    during = () => vault.lock();
    await expect(approve()(id)).rejects.toThrow();
    await vault.unlock('correct horse');
    during = () => {};
    const failing: Approver = { ...approver, approve: () => { throw new PlainError('No.'); }, takeBack: async (file) => { takenBack.push(file); throw new Error('secret'); } };
    await expect(makeApprove({ vault, clock: { now: () => now } }, { 'lab-draft': failing } as unknown as Parameters<typeof makeApprove>[1], () => {})(id)).rejects.toThrow('No.');
    expect(takenBack).toEqual(['the file', 'the file']);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('secret');
    expect(vault.read((db) => getDraft(db, id)).state).toBe('waiting');
  });

  it('says itself what is missing, or leaves that to the general sentence', async () => {
    const id = receive();
    write((db) => saveDraft(db, id, { content: { title: '' }, leftOut: [] }));
    for (const [words, said] of [['Give it a title.', 'Give it a title.'], [null, 'Something in this draft is missing']] as const) {
      const own = { ...approver, missing: (content: unknown) => ((content as { title: string }).title === '' ? words : 'wrong') };
      await expect(makeApprove({ vault, clock: { now: () => now } }, { 'lab-draft': own } as Parameters<typeof makeApprove>[1], () => {})(id)).rejects.toThrow(said);
    }
    expect(prepared).toEqual([]);
  });
});

it('approves a lab without its unit, once that is deleted', async () => {
  write((db) => {
    db.run("INSERT INTO course(id, name, folder, position) VALUES('c', 'Biology', 'Biology', 0)");
    db.run("INSERT INTO unit(id, course_id, name, folder, position) VALUES('u', 'c', 'Enzymes', 'Enzymes', 0)");
  });
  const id = receive();
  expect(await ask('drafts:setUnit', { id, unitId: 'u' })).toMatchObject({ ok: true });
  expect(await read(id)).toMatchObject({ unitId: 'u', unitName: 'Enzymes' });
  write((db) => db.run("DELETE FROM unit WHERE id = 'u'"));
  const answer = (await ask('drafts:approve', { id })) as { value: { becameId: string } };
  expect(vault.read((db) => getLab(db, answer.value.becameId))).toMatchObject({ unitId: null, content: sampleLab() });
});
