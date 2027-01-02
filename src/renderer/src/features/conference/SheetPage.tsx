import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import type { ConferenceSheet } from '../../../../shared/contract/conference';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { PracticeNote } from '../../components/PracticeNote';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { SheetEditor } from './SheetEditor';
import { SHEET_TABLES } from './tables';
import './style.css';

/** One student's sheet. With `?class=` in the address she came from the sheets of that class. */
export function SheetPage() {
  const { id = '' } = useParams();
  const classId = useSearchParams()[0].get('class');
  return (
    <main className="screen">
      <p className="back">
        {classId ? (
          <Link to={`/classes/${classId}/conference`}>Back to the conference sheets</Link>
        ) : (
          <Link to={`/classes/students/${id}`}>Back to the student</Link>
        )}
      </p>
      <Sheet key={id} studentId={id} />
    </main>
  );
}

function Sheet({ studentId }: { studentId: string }) {
  const { data: stored, error } = useQuery('conference:get', { studentId }, SHEET_TABLES);
  const student = useQuery('students:get', { id: studentId }, ['student', 'enrolment', 'class']);
  const samples = useQuery('samples:list', { studentId }, ['sample']);
  const { error: notDrafted, run } = useAction();
  const [replaced, setReplaced] = useState<{ turn: number; sheet: ConferenceSheet } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const hasNone = stored === null;
  useEffect(() => {
    // Without `replace`, one that is there by now is left alone.
    if (hasNone) void run(async () => void (await invoke('conference:draft', { studentId, replace: false })));
  }, [hasNone, run, studentId]);

  const opened = replaced?.sheet ?? stored;
  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="conf-heading">
        Conference sheet
      </h1>
      {student.data && (
        <p className="conf-student">
          <strong>{student.data.name}</strong>
          {student.data.classes.length > 0 && <span>{student.data.classes.map(({ name }) => name).join(', ')}</span>}
          <span>
            Code <span className="code">{student.data.code}</span>
          </span>
        </p>
      )}
      {student.data?.practice && <PracticeNote />}
      <ErrorText text={notDrafted ?? error ?? samples.error ?? student.error} />
      {stored && opened && samples.data && (
        <SheetEditor
          key={replaced?.turn ?? 0}
          opened={opened}
          stored={stored}
          samples={samples.data}
          onReplaced={(sheet) => {
            setReplaced((last) => ({ turn: (last?.turn ?? 0) + 1, sheet }));
            // The button she pressed is gone.
            heading.current?.focus();
          }}
        />
      )}
    </>
  );
}
