// The misconceptions of one class on one assignment: how many students, and who.
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { fullNames } from '../../../../shared/grading/full-names';
import { shuffled } from '../../../../shared/grading/shuffle';
import { ErrorText } from '../../components/ErrorText';
import { PracticeNote } from '../../components/PracticeNote';
import { useQuery } from '../../hooks/useQuery';
import { useNamesHidden } from './hidden-names';

const TABLES = ['assignment', 'assignment_class', 'class', 'enrolment', 'student', 'comment_use'];

export function CameUp() {
  const { assignmentId = '', classId = '' } = useParams();
  const of = { assignmentId, classId };
  const topics = useQuery('scores:cameUp', of, TABLES);
  const sheet = useQuery('scores:get', of, TABLES).data;
  // Starts as the scoring switch stands, and does not change it.
  const scoringHidden = useNamesHidden();
  const [hidden, setHidden] = useState(scoringHidden);
  const error = topics.error;
  // Judged by the whole class, as the scoring screen does.
  const nameOf = sheet && fullNames(sheet.entries.map((entry) => entry.student));

  return (
    <main className="screen">
      <p className="back">
        <Link to={`/grading/${assignmentId}/${classId}`}>Back to scoring</Link>
      </p>
      <h1>What came up</h1>
      {sheet && (
        <>
          <p className="help">
            {sheet.title} · {sheet.className}
          </p>
          {sheet.practice && <PracticeNote />}
          {!sheet.final && <p>Scoring is not finished.</p>}
        </>
      )}
      <div className="grade-toggles">
        <button type="button" aria-pressed={hidden} onClick={() => setHidden(!hidden)}>
          Hide names
        </button>
      </div>
      <ErrorText text={error} />
      {topics.data?.length === 0 && (
        <p className="help">
          No misconceptions yet. A comment counts here when it comes from the comment bank as a misconception.
        </p>
      )}
      {nameOf && topics.data && topics.data.length > 0 && (
        <ul className="grade-list">
          {topics.data.map(({ topic, students }) => (
            <li key={topic} aria-label={topic}>
              <h2 className="grade-came-topic">{topic}</h2>
              <p className="help">{students.length === 1 ? '1 student' : `${students.length} students`}</p>
              {/* In class order, codes would tell who is who. */}
              <ul className="grade-came-students">
                {(hidden ? shuffled(students, assignmentId) : students).map((student) => (
                  <li key={student.id}>{hidden ? student.code : nameOf(student)}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
