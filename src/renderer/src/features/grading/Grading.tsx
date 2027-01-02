import { Navigate, NavLink, Route, Routes } from 'react-router';
import { Rubrics } from './Rubrics';
import { EditRubric, NewRubric } from './RubricEditor';
import './style.css';

const PARTS = [
  { path: '/grading', label: 'Assignments' },
  { path: '/grading/rubrics', label: 'Rubrics' },
  { path: '/grading/comments', label: 'Comment bank' },
];

/** The links to the parts of Grading, above the one that is open. */
export function Grading() {
  return (
    <>
      <nav className="parts" aria-label="Grading">
        {PARTS.map(({ path, label }) => (
          <NavLink key={path} to={path} end={path === '/grading'} draggable={false}>
            {label}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<Assignments />} />
        <Route path="rubrics" element={<Rubrics />} />
        <Route path="rubrics/new" element={<NewRubric />} />
        <Route path="rubrics/:id" element={<EditRubric />} />
        <Route path="comments" element={<Comments />} />
        <Route path="*" element={<Navigate to="/grading" replace />} />
      </Routes>
    </>
  );
}

function Assignments() {
  return (
    <main className="screen">
      <h1>Grading</h1>
      <p className="help">No assignments yet.</p>
    </main>
  );
}

function Comments() {
  return (
    <main className="screen">
      <h1>Grading</h1>
      <p className="help">This arrives in a later build.</p>
    </main>
  );
}
