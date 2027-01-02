import { useState, type FormEvent } from 'react';
import type { Member } from '../../../../shared/class-view/groups';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { useAction } from '../../hooks/useAction';
import { onEscape } from '../../on-escape';
import { Fit } from './Fit';
import { changeVisit, useVisit, type Shown } from './visit';

const MOST = 100;

interface GroupsProps extends Shown {
  /** The groups to show. Null if none could be made with the sizes she chose. */
  members: Member[] | null;
  onMade(members: Member[] | null): void;
}

export function Groups({ classId, data: { students }, members, onMade }: GroupsProps) {
  const { absent, size, grouped } = useVisit();
  const [ticking, setTicking] = useState(members?.length === 0);
  const { error, run } = useAction();
  const here = students.map(({ id }) => id).filter((id) => !absent.has(id));
  const setSize = (change: Partial<typeof size>) => changeVisit({ size: { ...size, ...change } });

  const make = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const number = Number(size.typed);
      if (!Number.isInteger(number) || number < 1 || number > MOST) return `Type a whole number, from 1 to ${MOST}.`;
      if (here.length === 0) return students.length ? 'Nobody is ticked as here. Tick names first.' : 'This class has no students yet.';
      const made = await invoke('classView:makeGroups', {
        classId,
        size: size.by === 'size' ? { by: 'size', size: number } : { by: 'count', count: number },
        here,
      });
      if (made.allKeptApart) changeVisit({ grouped: true });
      onMade(made.allKeptApart ? made.members : null);
      setTicking(false);
    });
  };

  const tick = (id: string, isHere: boolean) => {
    const next = new Set(absent);
    if (isHere) next.delete(id);
    else next.add(id);
    changeVisit({ absent: next });
  };

  const failed = members === null && !ticking;
  const canClose = members === null || members.length > 0;
  return (
    <section
      className="class-view-groups"
      aria-label="Groups"
      onKeyDown={ticking && canClose ? onEscape(() => setTicking(false)) : undefined}
    >
      <form className="class-view-controls" onSubmit={make} noValidate>
        <fieldset>
          <legend className="class-view-unseen">Make groups by</legend>
          <label>
            <input type="radio" name="by" checked={size.by === 'size'} onChange={() => setSize({ by: 'size' })} />
            Students in a group
          </label>
          <label>
            <input type="radio" name="by" checked={size.by === 'count'} onChange={() => setSize({ by: 'count' })} />
            Number of groups
          </label>
        </fieldset>
        <Field label="How many" type="number" min={1} max={MOST} value={size.typed} onChange={(typed) => setSize({ typed })} />
        <button className="primary">Make groups</button>
        <button type="button" aria-expanded={ticking} disabled={ticking && !canClose} onClick={() => setTicking(!ticking)}>
          Who is here: {here.length} of {students.length}
        </button>
      </form>
      <ErrorText text={error} />
      {/* Always there, so that a screen reader announces what is put in it. */}
      <p role="status" className={failed ? 'class-view-again' : 'class-view-unseen'}>
        {failed && 'Try again with other sizes'}
      </p>
      {ticking ? (
        <Fit most={9}>
          <fieldset className="class-view-here">
            <legend className="class-view-unseen">Who is here</legend>
            {students.map(({ id, shownName }) => (
              <label key={id} data-fit="">
                <input type="checkbox" checked={!absent.has(id)} onChange={(event) => tick(id, event.target.checked)} />
                {shownName}
              </label>
            ))}
          </fieldset>
        </Fit>
      ) : (
        members && (
          <>
            {!grouped && <p className="class-view-last">From last time</p>}
            <GroupCards students={students} members={members} />
          </>
        )
      )}
    </section>
  );
}

function GroupCards({ students, members }: { students: Shown['data']['students']; members: Member[] }) {
  const names = new Map(students.map(({ id, shownName }) => [id, shownName]));
  const groups = [...new Set(members.map(({ group }) => group))];
  // Wider than high, as the screen is.
  const across = Math.ceil(Math.sqrt(groups.length * 1.4));
  return (
    <Fit most={9}>
      <div className="class-view-cards" style={{ gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}>
        {groups.map((group) => (
          <section key={group} aria-label={`Group ${group}`} data-fit="">
            <h2>Group {group}</h2>
            <ul>
              {members
                .filter((member) => member.group === group)
                .map(({ studentId, role }) => (
                  <li key={studentId}>
                    <span>{names.get(studentId)}</span> {role && <span className="class-view-role">{role}</span>}
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </Fit>
  );
}
