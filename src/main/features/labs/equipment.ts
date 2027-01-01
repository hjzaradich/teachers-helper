import { byName, distinctNames, sameName } from '../../../shared/labs/find';
import type { Db } from '../../vault/db';
import { listLabs } from './labs';

/** What any lab uses, and what she has ticked. Each name is there once, as the labs write it. */
export function listEquipment(db: Db): { name: string; owned: boolean }[] {
  const ticked = ownedNames(db);
  const used = listLabs(db).flatMap(({ equipment }) => equipment);
  return distinctNames([...used, ...ticked])
    .sort(byName)
    .map((name) => ({ name, owned: ticked.some((each) => sameName(each, name)) }));
}

/** Names are compared here, because the database tells "É" and "é" apart. */
export function setOwned(db: Db, { name, owned }: { name: string; owned: boolean }): void {
  const stored = ownedNames(db).filter((each) => sameName(each, name));
  if (!owned) for (const each of stored) db.run('DELETE FROM owned_equipment WHERE name = ?', [each]);
  else if (stored.length === 0) db.run('INSERT INTO owned_equipment(name) VALUES(?)', [name.trim()]);
}

const ownedNames = (db: Db) => db.all<{ name: string }>('SELECT name FROM owned_equipment').map(({ name }) => name);
