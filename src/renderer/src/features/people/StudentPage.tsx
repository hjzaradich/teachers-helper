import { useParams } from 'react-router';
import { SamplesPanel } from '../samples/SamplesPanel';
import './style.css';

export function StudentPage() {
  const { id } = useParams();
  return (
    <main className="screen">
      <h1>Student</h1>
      <p className="help">This arrives in a later build.</p>
      <SamplesPanel studentId={id!} />
    </main>
  );
}
