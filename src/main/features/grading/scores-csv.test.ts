import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../../vault/db';
import { createAssignment } from './assignments';
import { finalSheet, scoreSheet, setFinal, setLate, setLevel, setStatus } from './scores';
import { scoresCsv } from './scores-csv';
import { gradingDb, now } from './testing';

const HEADER = '\ufeffCode,Name,Status,Late,Hypothesis,Data,Analysis,Conclusion,Points,Out of,Percent\r\n';

let db: Db;
let a: string;
beforeEach(async () => {
  let templateId: string;
  ({ db, templateId } = await gradingDb());
  a = createAssignment(db, { title: 'Enzyme lab', day: '2027-01-08', rubricId: templateId, classIds: ['c1'] }, now).id;
});

const score = (studentId: string, levels: number[]) => {
  const { criteria } = scoreSheet(db, a, 'c1').rubric;
  levels.forEach((level, i) => setLevel(db, a, studentId, criteria[i]!.id, criteria[i]!.levels[level]!.id, now));
};
const csv = () => {
  setFinal(db, a, 'c1', true, now);
  return scoresCsv(finalSheet(db, a, 'c1'));
};

it('has one row for each student, in class order', () => {
  score('ada', [0, 0, 1, 2]);
  setLate(db, a, 'ada', true, now);
  score('ben', [0]);
  setStatus(db, a, 'ben', 'missing', now);
  expect(csv()).toBe(`${HEADER}ada,Ada Test,scored,yes,4,4,3,2,13,16,81.3\r\nben,Ben Test,missing,,,,,,,,\r\n`);
});

it('leaves the points blank for excused, and for a student who joined after Final', () => {
  score('ada', [0, 0, 0, 0]);
  setStatus(db, a, 'ben', 'excused', now);
  setFinal(db, a, 'c1', true, now);
  db.run("INSERT INTO student(id, code, name, sort_name, created_at) VALUES('dee', 'dee', '=Dee', 'Test, Dee', '')");
  db.run("INSERT INTO enrolment(class_id, student_id) VALUES('c1', 'dee')");
  expect(scoresCsv(finalSheet(db, a, 'c1')).split('\r\n').slice(2)).toEqual([
    'ben,Ben Test,excused,,,,,,,,',
    "dee,'=Dee,not scored,,,,,,,,",
    '',
  ]);
});

it('tells criteria of one name apart, and from the fixed columns, and counts weights', () => {
  db.run("UPDATE criterion SET name = 'Data' WHERE name = 'Analysis'");
  db.run("UPDATE criterion SET name = 'Points' WHERE name = 'Conclusion'");
  db.run("UPDATE criterion SET weight = 2 WHERE name = 'Hypothesis'");
  score('ada', [1, 0, 0, 0]);
  setStatus(db, a, 'ben', 'excused', now);
  const [header, row] = csv().split('\r\n');
  expect(header).toBe('\ufeffCode,Name,Status,Late,Hypothesis (weight 2),Data,Data (2),Points (2),Points,Out of,Percent');
  expect(row).toBe('ada,Ada Test,scored,,3,4,4,4,18,20,90');
});
