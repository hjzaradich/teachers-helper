import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { Fit } from './Fit';
import { changeVisit, useVisit, type Shown } from './visit';

export function Picker({ classId, data: { students } }: Shown) {
  const { picked, absent } = useVisit();
  const { error, run } = useAction();
  const here = students.map(({ id }) => id).filter((id) => !absent.has(id));
  const name = students.find(({ id }) => id === picked)?.shownName;

  const pick = () =>
    void run(async () => {
      const next = await invoke('classView:pick', { classId, here });
      changeVisit({ picked: next?.studentId ?? null });
      if (!next) return students.length ? 'Nobody is ticked as here. Tick names in Groups first.' : 'This class has no students yet.';
    });

  return (
    <section className="class-view-picker" aria-label="Pick a name">
      <Fit most={45} className="class-view-picked">
        <p role="status">{name}</p>
      </Fit>
      <ErrorText text={error} />
      <div className="class-view-controls">
        <button type="button" className="primary" onClick={pick}>
          Pick
        </button>
      </div>
    </section>
  );
}
