import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, expect, test } from 'vitest';

// The zips as `npm run skill` makes them: the one on the release, and the one inside it for Claude.
let dir: string;
const build = (name: string, timeZone: string) => {
  const folder = join(dir, name);
  const env = { ...process.env, TZ: timeZone };
  const run = spawnSync('node', ['scripts/build-skill.js', folder], { encoding: 'utf8', env });
  expect(run.stderr).toBe('');
  expect(run.status).toBe(0);
  return {
    release: readFileSync(join(folder, 'claude-skill.zip')),
    skill: readFileSync(join(folder, 'teachers-helper-skill.zip')),
  };
};

let zips: ReturnType<typeof build>;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'th-skill-'));
  zips = build('first', 'UTC');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('the release zip holds the zip for Claude, whole, and nothing else', () => {
  const inside = unzipSync(zips.release);
  expect(Object.keys(inside)).toEqual(['teachers-helper-skill.zip']);
  expect(Buffer.from(inside['teachers-helper-skill.zip']).equals(zips.skill)).toBe(true);
});

test('the zip for Claude holds the skill in one folder, and nothing else', () => {
  expect(Object.keys(unzipSync(zips.skill)).sort()).toEqual([
    'teachers-helper/SKILL.md',
    'teachers-helper/scripts/check_result.py',
  ]);
});

test('both come out the same at another time and in another time zone', async () => {
  // A zip keeps times to two seconds, so wait long enough that the clock would show.
  await new Promise((done) => setTimeout(done, 2100));
  const again = build('again', 'Pacific/Auckland');
  expect(again.skill.equals(zips.skill)).toBe(true);
  expect(again.release.equals(zips.release)).toBe(true);
});

test('the checker runs from the unpacked skill', () => {
  const unpacked = join(dir, 'unpacked');
  for (const [name, bytes] of Object.entries(unzipSync(zips.skill))) {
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
