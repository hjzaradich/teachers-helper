/* global __dirname, console */
// Builds dist/Teachers-Helper-Claude-trial.zip: the skill, one sample request and the teacher's steps.
// Needs the `zip` command and Playwright's Chromium, so run it in a cloud session.
const { execFileSync } = require('node:child_process');
const { cpSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('@playwright/test');
const { buildSkill } = require('./build-skill');

const root = resolve(__dirname, '..');
const name = 'Teachers-Helper-Claude-trial';
const dist = join(root, 'dist');
const kit = join(dist, name);

function zip(file, cwd, folder) {
  rmSync(file, { force: true });
  execFileSync('zip', ['-rqX', file, folder, '-x', '*/__pycache__/*', '*.DS_Store'], { cwd });
}

async function main() {
  rmSync(kit, { recursive: true, force: true });
  mkdirSync(kit, { recursive: true });

  // Zipped again inside the kit, so that Safari, which opens downloaded zips, leaves it whole.
  buildSkill(join(kit, 'teachers-helper-skill.zip'));

  const handoff = join(kit, 'Claude hand-off');
  cpSync(join(root, 'trial-kit', 'Claude hand-off'), handoff, { recursive: true });
  mkdirSync(join(handoff, 'results'), { recursive: true });
  // A folder with nothing in it can get lost on the way.
  writeFileSync(join(handoff, 'results', 'About this folder.txt'), 'Claude saves its answers here.\n');

  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(pathToFileURL(join(root, 'trial-kit', 'start-here.html')).href);
  await page.pdf({ path: join(kit, 'START HERE.pdf'), preferCSSPageSize: true });
  await browser.close();

  zip(join(dist, `${name}.zip`), dist, name);
  console.log(join(dist, `${name}.zip`));
}

main();
