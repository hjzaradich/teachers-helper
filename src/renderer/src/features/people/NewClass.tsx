import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { EMPTY_ROSTER, rosterEntries, type RosterForm } from '../../../../shared/people/roster';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { NameList, useRoster } from './NameList';
import { useKeepTyping } from './useKeepTyping';
import { useRosterDraft, type RosterDraft } from './useRosterDraft';

export function NewClass() {
  const kept = useRosterDraft(null);
  return kept.draft === undefined ? <main className="screen" /> : <NewClassForm kept={kept} />;
}

function NewClassForm({ kept }: { kept: RosterDraft }) {
  const [name, setName] = useState(kept.draft?.name ?? '');
  const [form, setForm] = useState(kept.draft?.form ?? EMPTY_ROSTER);
  const typeName = (text: string) => {
    setName(text);
    kept.keep(text, form);
  };
  const typeForm = (next: RosterForm) => {
    setForm(next);
    kept.keep(name, next);
  };
  const [schoolOk, setSchoolOk] = useState(false);
  const [asking, setAsking] = useState(false);
  const confirmed = useQuery('classes:schoolOk', undefined, ['app_value']);
  const { roster, error: loadError } = useRoster(form, false);
  const { error, run } = useAction();
  const navigate = useNavigate();
  const cancelButton = useRef<HTMLButtonElement>(null);
  const stay = useKeepTyping(cancelButton);

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!roster) return;
    void run(async () => {
      const students = rosterEntries(roster.lines);
      if (typeof students === 'string') return students;
      // The main process drops the draft with the save. Nothing typed meanwhile may bring it back.
      kept.hold();
      const { id } = await invoke('classes:create', { name, students, schoolOk }).catch((thrown: unknown) => {
        kept.release(name, form);
        throw thrown;
      });
      void navigate(`/classes/${id}`, { replace: true });
    });
  };

  const leave = () =>
    void run(async () => {
      await kept.discard();
      void navigate('/classes');
    });
  const cancel = () => (name || form.pasted ? setAsking(true) : leave());

  return (
    <main className="screen">
      <h1>New class</h1>
      {/* noValidate: the main process says what is missing, in our words. */}
      <form className="people-new" onSubmit={save} onKeyDown={onEscape(cancel)} onFocus={stay.onFocus} noValidate>
        {confirmed.data === false && (
          <>
            <p>Before you enter real students, check that your school allows it.</p>
            <label className="check">
              <input type="checkbox" checked={schoolOk} onChange={(event) => setSchoolOk(event.target.checked)} />
              My school allows me to keep class records in this app
            </label>
          </>
        )}
        <Field label="Class name" type="text" maxLength={100} autoFocus value={name} onChange={typeName} />
        <NameList form={form} onChange={typeForm} roster={roster} />
        <ErrorText text={error ?? kept.error ?? loadError ?? confirmed.error} />
        {asking && (
          <Question
            text="Discard this new class? What you typed is lost."
            yes="Discard"
            no="Keep typing"
            onYes={leave}
            onNo={() => {
              setAsking(false);
              stay.back();
            }}
          />
        )}
        <div className="actions">
          <button type="button" ref={cancelButton} onClick={cancel}>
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
