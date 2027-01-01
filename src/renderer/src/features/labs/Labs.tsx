import { Link, Navigate, Route, Routes, useNavigate } from 'react-router';
import type { LabSummary } from '../../../../shared/contract/labs';
import { DRAFT_NOTE, periodsText, SAFETY_STEPS } from '../../../../shared/labs/words';
import { ErrorText } from '../../components/ErrorText';
import { useQuery } from '../../hooks/useQuery';
import { EditLab, NewLab } from './LabEditor';
import { LabPage } from './LabPage';
import './style.css';

export function Labs() {
  return (
    <Routes>
      <Route index element={<LabList />} />
      <Route path="new" element={<NewLab />} />
      <Route path=":id" element={<LabPage />} />
      <Route path=":id/edit" element={<EditLab />} />
      <Route path="*" element={<Navigate to="/teaching/labs" replace />} />
    </Routes>
  );
}

function LabList() {
  const labs = useQuery('labs:list', undefined, ['lab', 'lab_safety', 'unit']);
  const navigate = useNavigate();
  return (
    <main className="screen">
      <div className="labs-heading">
        <h1>Labs</h1>
        <button type="button" onClick={() => void navigate('/teaching/labs/new')}>
          New lab
        </button>
      </div>
      <ErrorText text={labs.error} />
      {labs.data?.length === 0 && <p className="help">No labs yet. Choose New lab to write one.</p>}
      {labs.data && labs.data.length > 0 && (
        <ul className="labs">
          {labs.data.map((lab) => (
            <LabItem key={lab.id} lab={lab} />
          ))}
        </ul>
      )}
    </main>
  );
}

function LabItem({ lab }: { lab: LabSummary }) {
  const facts = [lab.topic, periodsText(lab.periods), lab.unitName].filter(Boolean);
  return (
    <li>
      <h2>
        <Link to={`/teaching/labs/${lab.id}`}>{lab.title}</Link>
      </h2>
      {lab.drivingQuestion && <p>{lab.drivingQuestion}</p>}
      <p className="lab-quiet">{facts.join(' · ')}</p>
      {!lab.verified && <p className="lab-draft">{DRAFT_NOTE}</p>}
      {lab.safetyDone < SAFETY_STEPS.length && (
        <p className="lab-quiet">
          Safety check {lab.safetyDone} of {SAFETY_STEPS.length}
        </p>
      )}
    </li>
  );
}
