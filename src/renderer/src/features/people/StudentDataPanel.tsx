import { useState } from 'react';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import './style.css';

export function StudentDataPanel() {
  const status = useQuery('practice:status', undefined, ['class', 'student', 'assignment']);
  const [asking, setAsking] = useState(false);
  const { error, run } = useAction();
  const remove = () =>
    run(async () => {
      setAsking(false);
      await invoke('practice:remove', undefined);
    });
  return (
    <section className="panel">
      <h2>Student data</h2>
      {status.data?.loaded === false && <p className="help">The practice class is not loaded.</p>}
      {status.data?.loaded && (
        <button type="button" onClick={() => setAsking(true)}>
          Remove the practice class
        </button>
      )}
      {asking && (
        <Question
          text="Remove the practice class? Its made-up students go, with everything you added about them. Your own classes stay."
          yes="Remove it"
          no="Keep it"
          onYes={() => void remove()}
          onNo={() => setAsking(false)}
        />
      )}
      <ErrorText text={error ?? status.error} />
    </section>
  );
}
