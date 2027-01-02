// What the assignment and score tests start from. Only tests import this.
import { Db } from '../../vault/db';
import { migrate } from '../../vault/migrations';
import { saveRubric } from './rubrics';

export const now = new Date('2027-01-08T15:00:00Z');

/** Two real classes and a practice one, and one template of four criteria with levels 4 to 1. */
export async function gradingDb(): Promise<{ db: Db; templateId: string }> {
  const db = await Db.create();
  migrate(db);
  const klass = (id: string, practice = 0) =>
    db.run("INSERT INTO class(id, name, position, practice, created_at) VALUES(?, ?, 0, ?, '')", [id, id, practice]);
  klass('c1');
  klass('c2');
  klass('p1', 1);
  const student = (id: string, name: string, classId: string, sortName: string) => {
    db.run("INSERT INTO student(id, code, name, sort_name, created_at) VALUES(?, ?, ?, ?, '')", [id, id, name, sortName]);
    db.run('INSERT INTO enrolment(class_id, student_id) VALUES(?, ?)', [classId, id]);
  };
  student('ben', 'Ben Test', 'c1', 'Test, Ben');
  student('ada', 'Ada Test', 'c1', 'Test, Ada');
  student('cam', 'Cam Test', 'c2', 'Test, Cam');
  const { id: templateId } = saveRubric(
    db,
    {
      id: null,
      title: 'Lab report',
      criteria: ['Hypothesis', 'Data', 'Analysis', 'Conclusion'].map((name) => ({
        id: null,
        name,
        weight: 1,
        levels: [4, 3, 2, 1].map((points) => ({ id: null, points, description: `${name} ${points}` })),
      })),
    },
    now,
  );
  return { db, templateId };
}
