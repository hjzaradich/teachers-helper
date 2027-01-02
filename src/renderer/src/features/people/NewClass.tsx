import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { EMPTY_ROSTER, rosterEntries } from '../../../../shared/people/roster';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { NameList, useRoster } from './NameList';

export function NewClass() {
  const [name, setName] = useState('');
  const [form, setForm] = useState(EMPTY_ROSTER);
  const [schoolOk, setSchoolOk] = useState(false);
  const [asking, setAsking] = useState(false);
  const confirmed = useQuery('classes:schoolOk', undefined, ['app_value']);
  const { roster, error: loadError } = useRoster(form, false);
  const { error, run } = useAction();
  const navigate = useNavigate();

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!roster) return;
    void run(async () => {
      const students = rosterEntries(roster.lines);
      if (typeof students === 'string') return students;
      const { id } = await invoke('classes:create', { name, students, schoolOk });
      void navigate(`/classes/${id}`, { replace: true });
    });
  };

  const leave = () => void navigate('/classes');
  const cancel = () => (name || form.pasted ? setAsking(true) : leave());

  return (
    <main className="screen">
      <h1>New class</h1>
      {/* noValidate: the main process says what is missing, in our words. */}
      <form className="people-new" onSubmit={save} onKeyDown={onEscape(cancel)} noValidate>
        {confirmed.data === false && (
          <>
            <p>Before you enter real students, check that your school allows it.</p>
            <label className="check">
              <input type="checkbox" checked={schoolOk} onChange={(event) => setSchoolOk(event.target.checked)} />
              My school allows me to keep class records in this app
            </label>
          </>
        )}
        <Field label="Class name" type="text" maxLength={100} autoFocus value={name} onChange={setName} />
        <NameList form={form} onChange={setForm} roster={roster} />
        <ErrorText text={error ?? loadError ?? confirmed.error} />
        {asking && (
          <Question
            text="Discard this new class? What you typed is lost."
            yes="Discard"
            no="Keep typing"
            onYes={leave}
            onNo={() => setAsking(false)}
          />
        )}
        <div className="actions">
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Save class
          </button>
        </div>
      </form>
    </main>
  );
}
