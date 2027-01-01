import { beforeEach, expect, it } from 'vitest';
import type { LabEdit } from '../../../shared/contract/labs';
import { blankLab } from '../../../shared/lab-record';
import { toDraft } from '../../../shared/labs/draft';
import { dropDraft, keepDraft, readDraft } from '../../repos/drafts';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { dropEdit, getEdit, keepEdit } from './edits';
import { deleteLab, getLab, saveLab } from './labs';

const now = new Date('2027-01-08T15:00:00Z');
const later = new Date('2027-01-08T15:01:00Z');

let db: Db;
let id: string;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  id = saveLab(db, { id: null, content: blankLab('My lab'), unitId: null }, now).id;
});

const from = toDraft(blankLab('My lab'));
const edit = (title: string): LabEdit => ({ draft: { ...from, title }, pickedUnit: null, from });

it('keeps the newest edit of each lab and of a new one, with its time', () => {
  expect(getEdit(db, id)).toBeNull();
  keepEdit(db, id, edit('One'), now);
  keepEdit(db, id, edit('Two'), later);
  keepEdit(db, null, edit('New'), now);
  expect(getEdit(db, id)).toEqual({ ...edit('Two'), keptAt: later.toISOString() });
  expect(getEdit(db, null)).toEqual({ ...edit('New'), keptAt: now.toISOString() });
  dropEdit(db, null);
  expect(getEdit(db, null)).toBeNull();
  expect(getEdit(db, id)).not.toBeNull();
});

it('leaves the lab as it is', () => {
  const before = getLab(db, id);
  keepEdit(db, id, edit('Two'), now);
  expect(getLab(db, id)).toEqual(before);
});

it('goes with its lab, and is not kept for a lab that is gone', () => {
  keepEdit(db, id, edit('Two'), now);
  keepEdit(db, null, edit('New'), now);
  deleteLab(db, id);
  expect(readDraft(db, `lab:${id}`)).toBeNull();
  keepEdit(db, id, edit('Late'), later);
  expect(readDraft(db, `lab:${id}`)).toBeNull();
  expect(getEdit(db, null)).not.toBeNull();
});

it('treats what does not fit as not there, and does not delete it', () => {
  for (const content of ['{', 'null', '{}', JSON.stringify({ ...edit('x'), extra: 1 }), JSON.stringify({ ...edit('x'), draft: {} })]) {
    keepDraft(db, `lab:${id}`, content, now);
    expect(getEdit(db, id), content).toBeNull();
    expect(readDraft(db, `lab:${id}`)?.content).toBe(content);
  }
  dropDraft(db, `lab:${id}`);
});
