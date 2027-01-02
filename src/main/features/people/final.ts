import type { Db } from '../../vault/db';

/**
 * The one answer to whether a student's score may go into slips, exports and conference sheets.
 * Final is set for a class. What counts are the classes of the assignment that the student is in now,
 * and one that is final is enough, as it also locks the score. For a student who is in none of them any
 * more, the classes they left count. With no class of it left, such as after a class was deleted, it is not final.
 */
export function isScoreFinal(db: Db, assignmentId: string, studentId: string): boolean {
  const classes = db.all<{ here: number; final: number }>(
    `SELECT e.left_on IS NULL AS here, a.final_at IS NOT NULL AS final
     FROM assignment_class a JOIN enrolment e ON e.class_id = a.class_id
     WHERE a.assignment_id = ? AND e.student_id = ?`,
    [assignmentId, studentId],
  );
  const now = classes.filter((c) => c.here);
  return (now.length > 0 ? now : classes).some((c) => c.final);
}
