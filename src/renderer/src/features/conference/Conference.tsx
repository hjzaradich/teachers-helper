import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { ConferenceInvoke } from '../../../../shared/contract/conference';
import { namesWithCodes } from '../../../../shared/people/labels';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { PracticeNote } from '../../components/PracticeNote';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { SheetOutput } from './SheetOutput';
import { SHEET_TABLES } from './tables';
import './style.css';

type Row = ConferenceInvoke['conference:list'][1][number];

const STATES: Record<Row['state'], string> = { none: 'No sheet', draft: 'Draft', approved: '✓ Approved' };

/** The sheets of a class. */
export function Conference() {
  const { id = '' } = useParams();
  const { data: rows, error } = useQuery('conference:list', { classId: id }, SHEET_TABLES);
  const klass = useQuery('classes:get', { id }, ['class']);
  return (
    <main className="screen">
      <p className="back">
        <Link to={`/classes/${id}`}>Back to the class</Link>
      </p>
      <h1>Conference sheets</h1>
      {klass.data && <p className="conf-student">{klass.data.info.name}</p>}
      {klass.data?.info.practice && <PracticeNote />}
      <ErrorText text={error} />
      {rows && <Sheets key={id} classId={id} rows={rows} />}
    </main>
  );
}

function Sheets({ classId, rows }: { classId: string; rows: Row[] }) {
  const [drafted, setDrafted] = useState(0);
  const { error, run } = useAction();
  const approved = rows.filter(({ state }) => state === 'approved').map(({ student }) => student.id);
  const allHaveOne = rows.every(({ state }) => state !== 'none');
  const names = namesWithCodes(rows.map(({ student }) => student));

  const draft = () =>
    run(async () => {
      setDrafted(0);
      setDrafted((await invoke('conference:draftMissing', { classId })).drafted);
    });

  if (rows.length === 0) return <p className="help">No students in this class yet.</p>;
  return (
    <>
      <p>Read and approve each sheet before you print it. Nothing that is a draft can be printed.</p>
      <div className="conf-actions">
        <div>
          {/* Not "disabled" once all have one, which would take the focus away. */}
          <button type="button" aria-disabled={allHaveOne} onClick={() => !allHaveOne && void draft()}>
            Draft the ones that have none
          </button>
          <p className="help" role="status">
            {drafted > 0 && `${drafted} ${drafted === 1 ? 'sheet' : 'sheets'} drafted.`}
          </p>
          <ErrorText text={error} />
        </div>
        <SheetOutput
          studentIds={approved}
          labels={{ print: 'Print the approved ones', save: 'Save the approved ones as PDF' }}
          notYet={approved.length > 0 ? null : 'None is approved yet.'}
        />
      </div>
      <ul className="conf-list" aria-label="Students">
        {rows.map(({ student, state, outdated }) => (
          <li key={student.id}>
            <Link to={`/classes/students/${student.id}/conference?class=${encodeURIComponent(classId)}`}>
              {names.get(student.id)}
            </Link>
            <span className={`conf-state conf-${state}`}>{STATES[state]}</span>
            {outdated && <span className="conf-old">Scores have changed since you wrote this.</span>}
          </li>
        ))}
      </ul>
    </>
  );
}
