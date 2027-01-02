import { useId, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { LONGEST_ROLE, MOST_ROLES, rolesProblem, TOO_MANY_ROLES } from '../../../../shared/class-view/roles';
import type { ClassViewInvoke } from '../../../../shared/contract/class-view';
import type { PeopleInvoke } from '../../../../shared/contract/people';
import { namesWithCodes } from '../../../../shared/people/labels';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { PracticeNote } from '../../components/PracticeNote';
import { useAction } from '../../hooks/useAction';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useQuery } from '../../hooks/useQuery';
import './style.css';

type Pair = [string, string];
type Private = ClassViewInvoke['classView:getPrivate'][1];

/** Inside the normal app, never in class view: who is kept apart, and the roles. */
export function GroupSettings() {
  const { id = '' } = useParams();
  const group = useQuery('classes:get', { id }, ['class', 'enrolment', 'student']);
  // Asked for once, as nothing but this screen changes it.
  const kept = useQuery('classView:getPrivate', { classId: id }, []);
  return (
    <main className="screen group-settings">
      <p className="back">
        <Link to={`/classes/${id}`}>Back to the class</Link>
      </p>
      <h1>Group settings</h1>
      <p className="help">Only you see this. Class view never shows it.</p>
      <ErrorText text={group.error ?? kept.error} />
      {group.data && kept.data && <Settings key={id} {...group.data} kept={kept.data} />}
    </main>
  );
}

interface Shown {
  pairs: Pair[];
  /** The name as it is saved, or '' for a new one that has none yet. */
  roles: { key: number; name: string }[];
}

/**
 * Each change is saved at once, and always with everything else here. `put` changes what is shown before
 * it asks, so that a role that saves as she leaves its field and the button she presses next both count.
 */
function useSettings(classId: string, kept: Private) {
  const [shown, setShown] = useState<Shown>({
    pairs: kept.keepApart,
    roles: kept.roles.map((name, key) => ({ key, name })),
  });
  const newest = useRef(shown);
  const show = (next: Partial<Shown>) => {
    newest.current = { ...newest.current, ...next };
    setShown(newest.current);
  };
  const put = (next: Partial<Shown>) => {
    show(next);
    const { pairs, roles } = newest.current;
    return invoke('classView:setPrivate', {
      classId,
      keepApart: pairs,
      roles: roles.map(({ name }) => name).filter(Boolean),
    });
  };
  return { shown, newest, show, put };
}

type Settings = ReturnType<typeof useSettings>;

function Settings({ info, students, former, kept }: PeopleInvoke['classes:get'][1] & { kept: Private }) {
  const settings = useSettings(info.id, kept);
  return (
    <>
      {info.practice && <PracticeNote />}
      <KeepApart settings={settings} students={students} former={former} />
      <Roles settings={settings} />
    </>
  );
}

type Roster = Pick<PeopleInvoke['classes:get'][1], 'students' | 'former'>;

const isPair = (a: string, b: string) => (pair: Pair) => pair.includes(a) && pair.includes(b);

function KeepApart({ settings: { shown, newest, show, put }, students, former }: Roster & { settings: Settings }) {
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const { error, run } = useAction();
  const heading = useRef<HTMLHeadingElement>(null);
  const names = namesWithCodes([...students, ...former]);

  /** If it is not saved, it is not shown as saved either. */
  const save = async (pairs: Pair[]) => {
    const before = newest.current.pairs;
    try {
      await put({ pairs });
    } catch (thrown) {
      show({ pairs: before });
      throw thrown;
    }
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (!first || !second) return 'Choose two students.';
      if (first === second) return 'Choose two different students.';
      const { pairs } = newest.current;
      if (pairs.some(isPair(first, second))) return 'These two are already kept apart.';
      await save([...pairs, [first, second]]);
      setFirst('');
      setSecond('');
    });
  };
  const remove = (gone: Pair) =>
    void run(async () => {
      await save(newest.current.pairs.filter((pair) => pair !== gone));
      heading.current?.focus();
    });

  const choice = { students, names };
  return (
    <section className="panel">
      <h2 ref={heading} tabIndex={-1}>
        Keep apart
      </h2>
      <p className="help">The group maker puts these students in different groups.</p>
      {students.length < 2 ? (
        <p>A pair needs two students. Add students to the class first.</p>
      ) : (
        <form className="group-pair" onSubmit={add}>
          <StudentChoice label="Student" value={first} onChange={setFirst} {...choice} />
          <StudentChoice label="Apart from" value={second} onChange={setSecond} {...choice} />
          <button type="submit">Keep apart</button>
        </form>
      )}
      <ErrorText text={error} />
      {shown.pairs.length > 0 && (
        <ul className="group-list" aria-label="Kept apart">
          {shown.pairs.map((pair) => {
            const both = pair.map((id) => names.get(id)).join(' and ');
            const left = former.filter(({ id }) => pair.includes(id)).map(({ id }) => names.get(id));
            return (
              <li key={pair.join()}>
                <span>
                  {both}
                  {left.length > 0 && (
                    <span className="help group-left">
                      {left.join(' and ')} left this class. The pair counts again if {left.length > 1 ? 'both are' : 'they are'} added
                      back.
                    </span>
                  )}
                </span>
                <button type="button" aria-label={`Remove ${both}`} onClick={() => remove(pair)}>
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface StudentChoiceProps {
  label: string;
  value: string;
  students: { id: string }[];
  names: Map<string, string>;
  onChange(id: string): void;
}

function StudentChoice({ label, value, students, names, onChange }: StudentChoiceProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose a student</option>
        {students.map((student) => (
          <option key={student.id} value={student.id}>
            {names.get(student.id)}
          </option>
        ))}
      </select>
    </div>
  );
}

function Roles({ settings }: { settings: Settings }) {
  const { shown, newest, show, put } = settings;
  const { error, run } = useAction();
  const heading = useRef<HTMLHeadingElement>(null);
  const add = () =>
    void run(async () => {
      const { roles } = newest.current;
      if (roles.length >= MOST_ROLES) return TOO_MANY_ROLES;
      show({ roles: [...roles, { key: Math.max(-1, ...roles.map(({ key }) => key)) + 1, name: '' }] });
    });
  const remove = (gone: number) =>
    void run(async () => {
      const before = newest.current.roles;
      try {
        await put({ roles: before.filter(({ key }) => key !== gone) });
      } catch (thrown) {
        show({ roles: before });
        throw thrown;
      }
      heading.current?.focus();
    });
  return (
    <section className="panel">
      <h2 ref={heading} tabIndex={-1}>
        Roles
      </h2>
      <p className="help">Each group hands these out, from the top of the list. All your classes have the same roles.</p>
      <ul className="group-list" aria-label="Roles">
        {shown.roles.map((role, i) => (
          <RoleRow key={role.key} settings={settings} role={role} n={i + 1} onRemove={() => remove(role.key)} />
        ))}
      </ul>
      <button type="button" onClick={add}>
        Add role
      </button>
      <ErrorText text={error} />
    </section>
  );
}

interface RoleRowProps {
  settings: Settings;
  role: Shown['roles'][number];
  n: number;
  onRemove(): void;
}

function RoleRow({ settings: { newest, put }, role, n, onRemove }: RoleRowProps) {
  const errorId = useId();
  const { text, setText, error } = useAutoSave({
    value: role.name,
    save: async (typed) => {
      const { roles } = newest.current;
      // One that she removed is not saved again when its field goes.
      if (!roles.some(({ key }) => key === role.key)) return;
      const name = typed.trim();
      const others = roles.filter(({ key, name: other }) => key !== role.key && other);
      const problem = rolesProblem([...others.map((other) => other.name), name]);
      if (problem) throw new Error(problem);
      await put({ roles: roles.map((each) => (each.key === role.key ? { ...each, name } : each)) });
    },
  });
  return (
    <li>
      <div>
        <Field
          label={`Role ${n}`}
          type="text"
          maxLength={LONGEST_ROLE}
          autoFocus={role.name === ''}
          value={text}
          errorId={error ? errorId : undefined}
          onChange={setText}
        />
        <ErrorText text={error} id={errorId} />
      </div>
      <button type="button" aria-label={`Remove role ${n}`} onClick={onRemove}>
        Remove
      </button>
    </li>
  );
}
