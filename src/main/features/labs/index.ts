import { z } from 'zod';
import { labRecordSchema } from '../../../shared/lab-record';
import { starterLabs } from '../../content';
import { handle } from '../../ipc/register';
import type { FeatureContext } from '../context';
import { listEquipment, setOwned } from './equipment';
import { deleteLab, getLab, listLabs, saveLab, seedLabs, setLabVerified, unseeded } from './labs';

const UNLOCKED = { requiresUnlocked: true };

/** Called once, at start-up. */
export function registerLabs({ vault, clock, onDay }: FeatureContext): void {
  onDay(() => {
    if (vault.read((db) => unseeded(db, starterLabs)).length === 0) return;
    vault.write((db) => seedLabs(db, starterLabs, clock.now()), ['lab']);
  });

  handle('labs:list', z.void(), () => vault.read(listLabs), UNLOCKED);
  handle('labs:get', z.strictObject({ id: z.string() }), ({ id }) => vault.read((db) => getLab(db, id)), UNLOCKED);
  handle(
    'labs:save',
    z.strictObject({ id: z.string().nullable(), content: labRecordSchema, unitId: z.string().nullable() }),
    // Tasks show the title of the lab they are about.
    (input) => vault.write((db) => saveLab(db, input, clock.now()), ['lab', 'lab_safety', 'task']),
    UNLOCKED,
  );
  handle(
    'labs:setVerified',
    z.strictObject({ id: z.string(), verified: z.boolean() }),
    ({ id, verified }) => vault.write((db) => setLabVerified(db, id, verified, clock.now()), ['lab']),
    UNLOCKED,
  );
  handle(
    'labs:delete',
    z.strictObject({ id: z.string() }),
    ({ id }) => vault.write((db) => deleteLab(db, id), ['lab', 'lab_safety', 'lab_run', 'task']),
    UNLOCKED,
  );

  handle('labs:equipment', z.void(), () => vault.read(listEquipment), UNLOCKED);
  handle(
    'labs:setOwned',
    // As long as a name in a lab can be.
    z.strictObject({ name: z.string().trim().min(1).max(200), owned: z.boolean() }),
    (input) => vault.write((db) => setOwned(db, input), ['owned_equipment']),
    UNLOCKED,
  );
}
