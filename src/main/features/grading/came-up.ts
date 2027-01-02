// The misconceptions that came up on one assignment in one class.
import type { StudentRef } from '../../../shared/people/types';
import type { Db } from '../../vault/db';
import { scoreSheet } from './scores';

const folded = (topic: string) => topic.trim().normalize('NFC').toLowerCase();

/** Each topic as first written, with its students in class order. The topic of most students comes first. */
export function cameUp(db: Db, assignmentId: string, classId: string): { topic: string; students: StudentRef[] }[] {
  const students = scoreSheet(db, assignmentId, classId).entries.map((entry) => entry.student);
  const here = new Set(students.map((student) => student.id));
  const uses = db.all<{ studentId: string; topic: string }>(
    `SELECT student_id AS studentId, topic FROM comment_use
     WHERE assignment_id = ? AND kind = 'misconception' ORDER BY at, rowid`,
    [assignmentId],
  );
  const topics = new Map<string, { topic: string; ids: Set<string> }>();
  for (const { studentId, topic } of uses) {
    const key = folded(topic ?? '');
    if (!key || !here.has(studentId)) continue;
    const found = topics.get(key) ?? { topic: topic.trim(), ids: new Set<string>() };
    found.ids.add(studentId);
    topics.set(key, found);
  }
  return [...topics.values()]
    .sort((a, b) => b.ids.size - a.ids.size)
    .map(({ topic, ids }) => ({ topic, students: students.filter((student) => ids.has(student.id)) }));
}
