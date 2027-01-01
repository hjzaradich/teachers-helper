import { beforeEach, expect, it } from 'vitest';
import { blankLab } from '../../../shared/lab-record';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { listEquipment, setOwned } from './equipment';
import { deleteLab, saveLab } from './labs';

const now = new Date('2027-01-08T15:00:00Z');

let db: Db;
beforeEach(async () => {
  db = await Db.create();
  migrate(db);
});

function addLab(title: string, names: string[]): string {
  const equipment = names.map((name) => ({ name, perGroup: 1, note: '' }));
  return saveLab(db, { id: null, content: { ...blankLab(title), equipment }, unitId: null }, now).id;
}
const stored = () => db.all<{ name: string }>('SELECT name FROM owned_equipment').map(({ name }) => name);

it('lists what every lab uses, each name once, sorted', () => {
  addLab('A', ['Tray', 'Écran', '100 mL cylinder', '']);
  addLab('B', ['tray ', 'e\u0301cran', '10 mL cylinder', 'Ruler']);
  expect(listEquipment(db)).toEqual(
    ['10 mL cylinder', '100 mL cylinder', 'Écran', 'Ruler', 'Tray'].map((name) => ({ name, owned: false })),
  );
});

it('ticks a name for every way it is written, and takes it back', () => {
  addLab('A', ['Écran', 'Tray']);
  setOwned(db, { name: ' écran ', owned: true });
  setOwned(db, { name: 'E\u0301CRAN', owned: true });
  expect(stored()).toEqual(['écran']);
  expect(listEquipment(db)).toEqual([{ name: 'Écran', owned: true }, { name: 'Tray', owned: false }]);
  setOwned(db, { name: 'Écran', owned: false });
  expect(stored()).toEqual([]);
});

it('takes back a name that is stored twice', () => {
  // As it could be after an import: the database tells these two apart.
  db.run("INSERT INTO owned_equipment(name) VALUES('Écran'), ('écran'), ('Tray')");
  expect(listEquipment(db)).toHaveLength(2);
  setOwned(db, { name: 'ÉCRAN', owned: false });
  expect(stored()).toEqual(['Tray']);
});

it('keeps what she ticked when no lab uses it any more', () => {
  const id = addLab('A', ['Hot plate', 'Tray']);
  setOwned(db, { name: 'Hot plate', owned: true });
  deleteLab(db, id);
  expect(listEquipment(db)).toEqual([{ name: 'Hot plate', owned: true }]);
});

it('does nothing when a name that is not ticked is taken back', () => {
  setOwned(db, { name: 'Tray', owned: false });
  expect(listEquipment(db)).toEqual([]);
});
