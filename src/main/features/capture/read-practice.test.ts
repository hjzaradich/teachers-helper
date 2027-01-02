// The practice classes have many alike names, so each student is typed every usual way.
import { expect, it } from 'vitest';
import { readCapture } from '../../../shared/capture/read';
import { practiceClasses } from '../../content/practice';

const tags = ['Lab skills', 'Participation', 'Praise', 'Concern'].map((name) => ({ name }));

it.each(practiceClasses.map((c) => [c.title, c] as const))('%s: never puts a note on the wrong student', (title, practice) => {
  const students = practice.students.map((student) => ({
    id: student.key,
    name: student.name,
    preferredName: student.preferredName,
    className: title,
    practice: true,
  }));
  const wrong: string[] = [];
  for (const student of students) {
    const words = student.name.split(' ');
    const [first, last] = [words[0]!, words[words.length - 1]!];
    const typed = [`${first} ${last[0]}`, `${first} ${last[0]}.`, `${student.preferredName} ${last[0]}`, student.name, student.preferredName];
    for (const name of typed) {
      for (const line of [name, `${name} praise good`, name.toLowerCase()]) {
        const { who } = readCapture(line, students, tags);
        const right = who.kind === 'one' ? who.student.id === student.id : who.kind === 'choose';
        if (!right) wrong.push(`${line} (${student.name}): ${who.kind === 'one' ? who.student.name : who.kind}`);
      }
    }
    expect(readCapture(`${student.name} praise`, students, tags).who, student.name).toEqual({ kind: 'one', student });
  }
  expect(wrong).toEqual([]);
});

it.each(practiceClasses.map((c) => [c.title, c] as const))('%s: asks about a shared first name in a sentence', (title, practice) => {
  const students = practice.students.map(({ key, name, preferredName }) => ({ id: key, name, preferredName, className: title, practice: true }));
  const firsts = students.map((student) => student.name.split(' ')[0]!);
  for (const first of new Set(firsts.filter((name, i) => firsts.indexOf(name) !== i))) {
    for (const rest of ['was late', 'is late', 'so happy', 'in lab late', 'an excellent lab', 'a bit late', 'had help']) {
      expect(readCapture(`${first} ${rest}`, students, tags).who.kind, `${first} ${rest}`).toBe('choose');
    }
  }
});
