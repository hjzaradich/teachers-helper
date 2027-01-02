import { beforeEach, describe, expect, it } from 'vitest';
import type { RubricEdit } from '../../../shared/contract/grading';
import { blankDraft } from '../../../shared/grading/rubric-draft';
import { keepDraft } from '../../repos/drafts';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { dropEdit, getEdit, keepEdit } from './edits';
import { saveRubric } from './rubrics';

const now = new Date('2027-01-08T15:00:00Z');
const edit: RubricEdit = { draft: { ...blankDraft(), title: ' half ' }, from: blankDraft() };
let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

describe('what she typed and did not save', () => {
  it('is kept as typed, for a new rubric or one that is there, until dropped', () => {
    const { criteria } = { criteria: [{ id: null, name: 'Claim', weight: 1, levels: [{ id: null, points: 1, description: '' }, { id: null, points: 0, description: '' }] }] };
    const { id } = saveRubric(db, { id: null, title: 'Posters', criteria }, now);
    for (const rubricId of [null, id]) {
      expect(getEdit(db, rubricId)).toBeNull();
      keepEdit(db, rubricId, edit, now);
      expect(getEdit(db, rubricId)).toEqual({ ...edit, keptAt: now.toISOString() });
      dropEdit(db, rubricId);
      expect(getEdit(db, rubricId)).toBeNull();
    }
  });

  it('is not kept for a rubric that is gone', () => {
    keepEdit(db, 'gone', edit, now);
    expect(getEdit(db, 'gone')).toBeNull();
  });

  it('is left alone if it no longer has the right shape', () => {
    keepDraft(db, 'rubric:new', 'not JSON', now);
    expect(getEdit(db, null)).toBeNull();
  });
});
