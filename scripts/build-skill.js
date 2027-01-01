/* global __dirname, console, process */
// Builds dist/teachers-helper-skill.zip, the skill she adds to Claude, and dist/claude-skill.zip, which
// holds it and is what each release carries. Safari opens a downloaded zip by itself, so the zip to
// give Claude is one level down, where it stays whole.
// Uses fflate and not the `zip` command, so that it runs on every machine.
const { mkdirSync, readdirSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { zipSync } = require('fflate');

const root = resolve(__dirname, '..');
const name = 'teachers-helper';
const source = join(root, 'skill', name);

// What running the checker or opening the folder on a Mac leaves behind.
const LEFTOVERS = ['__pycache__', '.DS_Store'];

// A zip records local time, so a date built from local parts gives the same bytes in every time zone.
const DATE = new Date(2027, 0, 1);

/** The files under one folder of the skill, by their names in the zip. */
function filesUnder(folder, inZip) {
  const entries = readdirSync(folder, { withFileTypes: true }).filter((entry) => !LEFTOVERS.includes(entry.name));
  return entries.flatMap((entry) => {
    const path = join(folder, entry.name);
    const named = `${inZip}/${entry.name}`;
    return entry.isDirectory() ? filesUnder(path, named) : [[named, readFileSync(path)]];
  });
}

function writeZip(file, entries) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, zipSync(Object.fromEntries(entries), { mtime: DATE }));
  return file;
}

/** The zip to give to Claude. */
function buildSkill(file) {
  return writeZip(file, filesUnder(source, name).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Both zips, in one folder. Returns the one for the release. */
function buildRelease(folder = join(root, 'dist')) {
  const skill = buildSkill(join(folder, `${name}-skill.zip`));
  return writeZip(join(folder, 'claude-skill.zip'), [[`${name}-skill.zip`, readFileSync(skill)]]);
}

module.exports = { buildSkill };

if (require.main === module) console.log(buildRelease(process.argv[2]));
