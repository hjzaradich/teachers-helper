import { Navigate, NavLink, Route, Routes } from 'react-router';
import { Calculator } from '../features/calculator/Calculator';
import { Labs } from '../features/labs/Labs';
import { Library } from '../features/library/Library';
import { OutlinePage } from '../features/plans/OutlinePage';
import { QuestionsPage } from '../features/plans/QuestionsPage';

const PLACES = [
  { path: 'units', label: 'Units' },
  { path: 'labs', label: 'Labs' },
  { path: 'calculator', label: 'Solution calculator' },
];

/** The links to the parts of Teaching, above the one that is open. */
export function Teaching() {
  return (
    <>
      <nav className="parts" aria-label="Teaching">
        {PLACES.map(({ path, label }) => (
          <NavLink key={path} to={`/teaching/${path}`} draggable={false}>
            {label}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route path="units/*" element={<Library />} />
        <Route path="labs/*" element={<Labs />} />
        <Route path="calculator" element={<Calculator />} />
        <Route path="outlines/:id" element={<OutlinePage />} />
        <Route path="questions/:id" element={<QuestionsPage />} />
        <Route path="*" element={<Navigate to="/teaching/units" replace />} />
      </Routes>
    </>
  );
}
