import { beforeEach, expect, it } from 'vitest';
import { blankLab } from '../../../shared/lab-record';
import { SAFETY_STEPS } from '../../../shared/labs/words';
import { starterLabs } from '../../content';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { getLab, listLabs, saveLab, seedLabs, setLabVerified } from './labs';
import { assertPrintable, confirmSafety } from './safety';

const now = new Date('2027-01-08T15:00:00Z');
const later = new Date('2027-01-09T15:00:00Z');
const REFUSED = 'Finish the steps under Before you print first.';

let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

function addStarter(into: Db): string {
  into.transaction(() => seedLabs(into, starterLabs.slice(0, 1), now));
  return listLabs(into)[0]!.id;
}
const confirmAll = (into: Db, id: string) => SAFETY_STEPS.forEach((step) => confirmSafety(into, id, step, true, now));
const verify = (into: Db, id: string) => setLabVerified(into, id, true, now);
const check = (id: string) => () => assertPrintable(getLab(db, id));

it('needs every step, and the reading', () => {
  const id = addStarter(db);
  expect(check(id)).toThrow(REFUSED);
  confirmAll(db, id);
  expect(check(id)).toThrow(REFUSED);
  verify(db, id);
  expect(check(id)).not.toThrow();
  confirmSafety(db, id, 'trial-run', false, now);
  expect(check(id)).toThrow(REFUSED);
});

it.each(SAFETY_STEPS)('refuses while only %s is left', (step) => {
  const id = addStarter(db);
  verify(db, id);
  confirmAll(db, id);
  confirmSafety(db, id, step, false, now);
  expect(check(id)).toThrow(REFUSED);
  // A step this version does not know is not one of the four.
  db.run("INSERT INTO lab_safety(lab_id, step, confirmed_at) VALUES(?, 'other', '2027-01-08')", [id]);
  expect(check(id)).toThrow(REFUSED);
  confirmSafety(db, id, step, true, now);
  expect(check(id)).not.toThrow();
});

it('refuses again once the lab has changed, or she takes back that she has read it', () => {
  const id = addStarter(db);
  verify(db, id);
  confirmAll(db, id);
  const content = structuredClone(getLab(db, id).content);
  content.materials[0]!.amount += 1;
  saveLab(db, { id, content, unitId: null }, now);
  expect(check(id)).toThrow(REFUSED);
  confirmAll(db, id);
  expect(check(id)).not.toThrow();
  setLabVerified(db, id, false, now);
  expect(check(id)).toThrow(REFUSED);
});

it('needs the four steps for a lab of her own too', () => {
  const { id } = saveLab(db, { id: null, content: blankLab('Mine'), unitId: null }, now);
  expect(check(id)).toThrow(REFUSED);
  confirmAll(db, id);
  expect(check(id)).not.toThrow();
});

it('keeps the time of the first confirmation, and only for that lab', () => {
  const id = addStarter(db);
  const { id: other } = saveLab(db, { id: null, content: blankLab('Mine'), unitId: null }, now);
  confirmSafety(db, id, 'sds', true, now);
  confirmSafety(db, id, 'sds', true, later);
  expect(getLab(db, id).safety).toEqual({ sds: now.toISOString(), risks: null, actions: null, 'trial-run': null });
  expect(Object.values(getLab(db, other).safety)).toEqual([null, null, null, null]);
  confirmSafety(db, other, 'sds', false, now);
  expect(getLab(db, id).safety.sds).toBe(now.toISOString());
  expect(() => confirmSafety(db, 'gone', 'sds', true, now)).toThrow('That lab is no longer there.');
});
