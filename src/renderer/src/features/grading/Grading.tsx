import { Navigate, NavLink, Route, Routes } from 'react-router';
import { Assignments } from './Assignments';
import { CameUp } from './CameUp';
import { CommentBank } from './CommentBank';
import { NewAssignment } from './NewAssignment';
import { Rubrics } from './Rubrics';
import { EditRubric, NewRubric } from './RubricEditor';
import { Scoring } from './Scoring';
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
        <Route path="new" element={<NewAssignment />} />
        <Route path=":assignmentId/:classId" element={<Scoring />} />
        <Route path=":assignmentId/:classId/came-up" element={<CameUp />} />
        <Route path="rubrics" element={<Rubrics />} />
        <Route path="rubrics/new" element={<NewRubric />} />
        <Route path="rubrics/:id" element={<EditRubric />} />
        <Route path="comments" element={<CommentBank />} />
        <Route path="*" element={<Navigate to="/grading" replace />} />
      </Routes>
    </>
  );
}
