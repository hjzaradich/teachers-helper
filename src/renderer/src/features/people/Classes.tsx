import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router';
import type { ClassInfo } from '../../../../shared/contract/people';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { PracticeNote } from '../../components/PracticeNote';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { ClassPage } from './ClassPage';
import { NewClass } from './NewClass';
import './style.css';

export function Classes() {
  return (
    <Routes>
      <Route index element={<ClassList />} />
      <Route path="new" element={<NewClass />} />
      <Route path=":id" element={<ClassPage />} />
      <Route path=":id/seating" element={<Seating />} />
      <Route path="*" element={<Navigate to="/classes" replace />} />
    </Routes>
  );
}

function ClassList() {
  const { data: classes, error: loadError } = useQuery('classes:list', undefined, ['class', 'enrolment']);
  const { error, run } = useAction();
  const navigate = useNavigate();
  const own = classes?.filter((each) => !each.practice) ?? [];
  const practice = classes?.filter((each) => each.practice) ?? [];
  const newClass = (
    <button type="button" onClick={() => void navigate('/classes/new')}>
      New class
    </button>
  );

  return (
    <main className="screen">
      <div className="people-heading">
        <h1>Classes</h1>
        {classes && classes.length > 0 && newClass}
      </div>
      <ErrorText text={loadError ?? error} />
      <UnsavedClass />
      {classes?.length === 0 && (
        <>
          <p>No classes yet.</p>
          <div className="people-buttons">
            <button type="button" onClick={() => void run(() => invoke('practice:load', undefined))}>
              Load the practice class
            </button>
            {newClass}
          </div>
        </>
      )}
      {own.length > 0 && <ClassLinks classes={own} />}
      {practice.length > 0 && (
        <>
          <PracticeNote />
          <ClassLinks classes={practice} />
        </>
      )}
    </main>
  );
}

/** What she typed for a new class and did not save, as after a lock. */
function UnsavedClass() {
  const { data } = useQuery('classes:getDraft', { classId: null }, ['draft']);
  const navigate = useNavigate();
  if (!data) return null;
  return (
    <div className="question">
      <p>You have a new class that is not saved yet.</p>
      <div className="actions">
        <button type="button" onClick={() => void navigate('/classes/new')}>
          Go on with it
        </button>
      </div>
    </div>
  );
}

function ClassLinks({ classes }: { classes: ClassInfo[] }) {
  return (
    <ul className="people-list">
      {classes.map(({ id, name, students }) => (
        <li key={id}>
          <Link to={`/classes/${id}`}>{name}</Link>
          <span className="people-quiet">
            {students} {students === 1 ? 'student' : 'students'}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Until the seating chart is built. */
function Seating() {
  const { id = '' } = useParams();
  return (
    <main className="screen">
      <p className="back">
        <Link to={`/classes/${id}`}>Back to the class</Link>
      </p>
      <h1>Seating</h1>
      <p className="help">This arrives in a later build.</p>
    </main>
  );
}
