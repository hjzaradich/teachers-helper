import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../../vault/db';
import { createAssignment } from './assignments';
import { finalSheet, saveComment, setFinal, setLate, setLevel, setStatus, scoreSheet } from './scores';
import { slips } from './slips';
import { gradingDb, now } from './testing';

let db: Db;
let a: string;
beforeEach(async () => {
  let templateId: string;
  ({ db, templateId } = await gradingDb());
  a = createAssignment(db, { title: 'Enzyme lab', day: '2027-01-08', rubricId: templateId, classIds: ['c1'] }, now).id;
});

const criteria = () => scoreSheet(db, a, 'c1').rubric.criteria;
/** Level 0 has 4 points. */
const score = (studentId: string, levels: number[]) =>
  levels.forEach((level, i) =>
    setLevel(db, a, studentId, criteria()[i]!.id, criteria()[i]!.levels[level]!.id, now),
  );
const comment = (studentId: string, criterionId: string | null, text: string) =>
  saveComment(db, { id: null, assignmentId: a, studentId, criterionId, commentId: null, text }, now);
const finish = () => {
  setFinal(db, a, 'c1', true, now);
  return finalSheet(db, a, 'c1');
};
/** The markup of one slip for each student who has one. */
const slipsOf = () => slips(finish()).body.text.split('<section').slice(1);
const words = (markup: string) =>
  markup.replace(/<wbr>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('the gate', () => {
  it('refuses a class that is not final, and gives the day with one that is', () => {
    score('ada', [0, 0, 0, 0]);
    score('ben', [0, 0, 0, 0]);
    expect(() => finalSheet(db, a, 'c1')).toThrow('c1 is not marked as final.');
    expect(finish().day).toBe('2027-01-08');
    setFinal(db, a, 'c1', false, now);
    expect(() => finalSheet(db, a, 'c1')).toThrow('not marked as final');
  });
});

describe('a slip', () => {
  it('has the name, assignment, date, levels with their text and the total', () => {
    score('ada', [0, 0, 1, 2]);
    score('ben', [1, 1, 1, 1]);
    const [ada, ben] = slipsOf().map(words);
    for (const part of ['Ada Test', 'Enzyme lab', 'Friday, January 8, 2027', 'Hypothesis : 4 points', 'Hypothesis 4']) {
      expect(ada).toContain(part);
    }
    expect(ada).toContain('Total: 13 of 16, 81.3%');
    expect(ben).toContain('Ben Test');
    expect(ben).toContain('Total: 12 of 16, 75%');
    expect(ada).not.toContain('Late');
    expect(ada).not.toContain('weight');
    expect(ada).not.toContain('made up');
  });

  it('puts comments under their criterion and the others at the end, as text', () => {
    score('ada', [0, 0, 0, 0]);
    setStatus(db, a, 'ben', 'excused', now);
    const long = `${'word '.repeat(398)}ending`.padEnd(2000, '!');
    comment('ada', criteria()[1]!.id, long);
    comment('ada', null, '<b>Well done</b>');
    const [ada, ...others] = slipsOf();
    expect(others).toEqual([]);
    expect(words(ada!)).toContain(long);
    expect(ada!.indexOf('ending')).toBeLessThan(ada!.indexOf('Analysis'));
    expect(ada).toContain('&lt;b&gt;Well done&lt;/b&gt;');
    expect(ada!.indexOf('Well done')).toBeGreaterThan(ada!.indexOf('Conclusion 4'));
  });

  it('says Late, and for a missing assignment has no levels and no total', () => {
    score('ada', [0, 0, 0, 0]);
    setLate(db, a, 'ada', true, now);
    score('ben', [0]);
    comment('ben', criteria()[0]!.id, 'Start here.');
    comment('ben', null, 'See me.');
    setStatus(db, a, 'ben', 'missing', now);
    const [ada, ben] = slipsOf().map(words);
    expect(ada).toContain('Late');
    for (const part of ['Missing', 'Hypothesis', 'Start here.', 'See me.']) expect(ben).toContain(part);
    for (const part of ['Total', 'points', 'Hypothesis 4', 'Data', 'Late']) expect(ben).not.toContain(part);
  });

  it('has the weights when they are not all 1, and a total that counts them', () => {
    db.run("UPDATE criterion SET weight = 2 WHERE name = 'Data'");
    score('ada', [0, 1, 0, 0]);
    setStatus(db, a, 'ben', 'excused', now);
    const ada = words(slipsOf()[0]!);
    expect(ada).toContain('Data (weight 2): 3 points');
    expect(ada).toContain('Hypothesis (weight 1): 4 points');
    expect(ada).toContain('Total: 18 of 20, 90%');
  });

  it('tells two students of one name apart by their codes', () => {
    db.run("UPDATE student SET name = 'Ada Test' WHERE id = 'ben'");
    score('ada', [0, 0, 0, 0]);
    score('ben', [0, 0, 0, 0]);
    const [one, other] = slipsOf().map(words);
    expect(one).toContain('Ada Test (ada)');
    expect(other).toContain('Ada Test (ben)');
  });

  it('carries the practice line for a made-up student, on each slip', () => {
    db.run('UPDATE student SET practice = 1');
    score('ada', [0, 0, 0, 0]);
    score('ben', [0, 0, 0, 0]);
    for (const slip of slipsOf()) expect(slip).toContain('Practice class: these students are made up.');
  });

  it('is not made for a student who joined after Final, and is refused if nobody has one', () => {
    setStatus(db, a, 'ada', 'excused', now);
    setStatus(db, a, 'ben', 'excused', now);
    const sheet = finish();
    db.run("INSERT INTO student(id, code, name, sort_name, created_at) VALUES('dee', 'dee', 'Dee Test', 'Test, Dee', '')");
    db.run("INSERT INTO enrolment(class_id, student_id) VALUES('c1', 'dee')");
    expect(() => slips(finalSheet(db, a, 'c1'))).toThrow('No student in this class has a slip.');
    expect(() => slips(sheet)).toThrow('No student in this class has a slip.');
  });
});
