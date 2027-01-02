import { beforeEach, expect, it } from 'vitest';
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { topicLabels } from './topic-labels';

let db: Db;
let count = 0;
const comment = (topic: string, unit = '', kind = 'misconception') =>
  db.run("INSERT INTO comment(id, kind, topic, text, unit, created_at) VALUES(?, ?, ?, 'The text of it.', ?, '')", [`c${count++}`, kind, topic, unit]);

beforeEach(async () => {
  db = await Db.create();
  migrate(db);
  db.run("INSERT INTO course(id, name, folder, position) VALUES('c', 'Biology', 'Biology', 0)");
  db.run("INSERT INTO unit(id, course_id, name, folder, position) VALUES('u', 'c', 'Énergie', 'Energy', 0)");
});

it('gives the topics of wrong ideas as texts and nothing else, each once and sorted', () => {
  comment('Osmosis');
  comment('Osmosis', 'Transport');
  comment('enzymes get used up');
  comment('Diffusion');
  comment('Clear graph', '', 'praise');
  comment('Units on axes', '', 'next-step');
  expect(topicLabels(db, null)).toEqual(['Diffusion', 'enzymes get used up', 'Osmosis']);
  expect(topicLabels(db, 'gone')).toEqual(['Diffusion', 'enzymes get used up', 'Osmosis']);
});

it('has those of the unit first, whatever the case of its name', () => {
  comment('Photosynthesis');
  comment('Respiration', 'ÉNERGIE');
  comment('ATP', 'énergie');
  comment('ATP', 'Cells');
  comment('Cells', 'Énergie and more');
  expect(topicLabels(db, 'u')).toEqual(['ATP', 'Respiration', 'Cells', 'Photosynthesis']);
});

it('no longer has the topic of an entry that was deleted', () => {
  comment('Osmosis');
  comment('Diffusion');
  db.run("DELETE FROM comment WHERE topic = 'Osmosis'");
  expect(topicLabels(db, null)).toEqual(['Diffusion']);
});
