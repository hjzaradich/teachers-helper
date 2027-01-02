import { inspect } from 'node:util';
import { afterEach, expect, it, vi } from 'vitest';
import { renewBackups } from './renew-backups';

// The order, the limits and the sentences are tested through the two that use it.

afterEach(() => vi.restoreAllMocks());

it('logs only the code of a removal that failed, as its message can name files', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const info = { id: 'new', createdAt: '2027-01-04T12:00:00.000Z', appVersion: '0', bytes: 1 };
  const failed = Object.assign(new Error('EACCES: /somewhere/Zebulon Quist'), { code: 'EACCES' });
  const result = await renewBackups({
    backUp: async () => ({ ok: true, info }),
    backups: { list: async () => [], removeAll: () => Promise.reject(failed), whileKeeping: (_id, work) => work() },
    deleteOld: true,
    limitMs: 1000,
    removed: () => {},
    words: { noneMade: 'None made.', stillThere: (count) => `${count} left.` },
  });
  expect(result).toEqual({ made: true, problem: 'Your earlier backups could not all be deleted.' });
  expect(inspect(log.mock.calls)).toContain('EACCES');
  expect(inspect(log.mock.calls)).not.toContain('Zebulon');
});
