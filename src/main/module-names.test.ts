import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// A Mac takes `Timer.tsx` and `timer.ts` for the same module, so a build that works on Linux fails there.
it('has no two modules whose names differ only in capitals or ending', () => {
  const root = join(__dirname, '..', '..');
  const modules = ['src', 'e2e']
    .flatMap((dir) => readdirSync(join(root, dir), { recursive: true }).map((file) => join(dir, String(file))))
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => file.replace(/\.tsx?$/, '').toLowerCase());
  expect(modules.length).toBeGreaterThan(100);
  expect(modules.filter((name, at) => modules.indexOf(name) !== at)).toEqual([]);
});
