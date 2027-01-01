import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, expect, test } from 'vitest';

// The zip as the release job makes it, and as she gets it.
let dir: string;
const build = (name: string, timeZone: string) => {
  const file = join(dir, name);
  const env = { ...process.env, TZ: timeZone };
  const run = spawnSync('node', ['scripts/build-skill.js', file], { encoding: 'utf8', env });
  expect(run.stderr).toBe('');
  expect(run.status).toBe(0);
  return readFileSync(file);
};

let zip: Buffer;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'th-skill-'));
  zip = build('skill.zip', 'UTC');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('holds the skill in one folder, and nothing else', () => {
  expect(Object.keys(unzipSync(zip)).sort()).toEqual([
    'teachers-helper/SKILL.md',
    'teachers-helper/scripts/check_result.py',
  ]);
});

test('comes out the same at another time and in another time zone', async () => {
  // A zip keeps times to two seconds, so wait long enough that the clock would show.
  await new Promise((done) => setTimeout(done, 2100));
  expect(build('again.zip', 'Pacific/Auckland').equals(zip)).toBe(true);
});

test('the checker runs from the unpacked zip', () => {
  const unpacked = join(dir, 'unpacked');
  for (const [name, bytes] of Object.entries(unzipSync(zip))) {
    mkdirSync(dirname(join(unpacked, name)), { recursive: true });
    writeFileSync(join(unpacked, name), bytes);
  }
  const sample = resolve('src/main/handoff/samples/lesson-outline');
  const args = ['teachers-helper/scripts/check_result.py', join(sample, 'request.json'), join(sample, 'result.json')];
  const run = spawnSync('python3', args, {
    cwd: unpacked,
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  expect(run.stdout + run.stderr).toContain('OK.');
  expect(run.status).toBe(0);
});
