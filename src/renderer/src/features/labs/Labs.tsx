import { useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router';
import { ErrorText } from '../../components/ErrorText';
import { useQuery } from '../../hooks/useQuery';
import { AskLinks } from '../handoff/ask/AskLinks';
import { Equipment } from './Equipment';
import { Finder, NO_FILTERS, type Filters } from './Finder';
import { EditLab, NewLab } from './LabEditor';
import { LabPage } from './LabPage';
import { UnfinishedEdit } from './Unfinished';
import './style.css';

export function Labs() {
  // Kept here, so that they are still set when she comes back from a lab.
  const [filters, setFilters] = useState(NO_FILTERS);
  return (
    <Routes>
      <Route index element={<LabList filters={filters} onFilters={setFilters} />} />
      <Route path="new" element={<NewLab />} />
      <Route path="equipment" element={<Equipment />} />
      <Route path=":id" element={<LabPage />} />
      <Route path=":id/edit" element={<EditLab />} />
      <Route path="*" element={<Navigate to="/teaching/labs" replace />} />
    </Routes>
  );
}

function LabList({ filters, onFilters }: { filters: Filters; onFilters(filters: Filters): void }) {
  const labs = useQuery('labs:list', undefined, ['lab', 'lab_safety', 'unit']);
  const equipment = useQuery('labs:equipment', undefined, ['lab', 'owned_equipment']);
  const navigate = useNavigate();
  const equipmentAnswered = equipment.data !== undefined || equipment.error !== null;
  return (
    <main className="screen">
      <div className="labs-heading">
        <h1>Labs</h1>
        <div className="lab-buttons">
          <button type="button" onClick={() => void navigate('/teaching/labs/equipment')}>
            Equipment
          </button>
          <button type="button" onClick={() => void navigate('/teaching/labs/new')}>
            New lab
          </button>
        </div>
      </div>
      <AskLinks unitId={null} />
      <UnfinishedEdit id={null} />
      <ErrorText text={labs.error ?? equipment.error} />
      {labs.data?.length === 0 && <p className="help">No labs yet. Choose New lab to write one.</p>}
      {labs.data && labs.data.length > 0 && equipmentAnswered && (
        <Finder labs={labs.data} equipment={equipment.data} filters={filters} onChange={onFilters} />
      )}
    </main>
  );
}
