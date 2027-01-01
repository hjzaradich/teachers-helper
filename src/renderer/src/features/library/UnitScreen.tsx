import { Link, useNavigate, useParams } from 'react-router';
import type { Material, Unit } from '../../../../shared/contract/library';
import { KIND_LABELS } from '../../../../shared/library/kinds';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { ForgetUnit } from './ForgetUnit';
import { NoLibrary } from './NoLibrary';
import { useLibrary } from './useLibrary';

const ALL_UNITS = '/teaching/units';

/** One unit and its files. */
export function UnitScreen() {
  const { id } = useParams();
  const { data, error } = useLibrary();
  const course = data?.courses.find(({ units }) => units.some((unit) => unit.id === id));
  const unit = course?.units.find((u) => u.id === id);

  return (
    <main className="screen library">
      <p className="back">
        <Link to={ALL_UNITS}>All units</Link>
      </p>
      <ErrorText text={error} />
      {data && !unit && <p>This unit is no longer in your library.</p>}
      {course && unit && <OneUnit courseName={course.name} unit={unit} available={data!.available} />}
    </main>
  );
}

function OneUnit({ courseName, unit, available }: { courseName: string; unit: Unit; available: boolean }) {
  const { error, run } = useAction();
  const navigate = useNavigate();
  const hasFolder = available && !unit.missing;

  return (
    <>
      <div className="row">
        <h1>{unit.name}</h1>
        {hasFolder && (
          <button type="button" onClick={() => void run(() => invoke('library:reveal', { unitId: unit.id }))}>
            Show in Finder
          </button>
        )}
      </div>
      <p className="quiet">{courseName}</p>
      <ErrorText text={error} />
      {!available && <NoLibrary />}
      {available && unit.missing && <ForgetUnit unit={unit} onForgotten={() => void navigate(ALL_UNITS)} />}
      {unit.materials.length > 0 && (
        <ul className="rows" aria-label="Files">
          {unit.materials.map((material) => (
            <FileRow key={material.id} material={material} />
          ))}
        </ul>
      )}
      {hasFolder && unit.materials.length === 0 && (
        <p>No files yet. Put files in this unit’s folder in Finder, and they show up here.</p>
      )}
    </>
  );
}

function FileRow({ material: { name, path, kind } }: { material: Material }) {
  const inFolder = path.slice(0, path.lastIndexOf('/') + 1);
  return (
    <li className="row">
      <span className="file">
        {name}
        {inFolder && <span className="quiet"> in {inFolder.slice(0, -1).replaceAll('/', ' › ')}</span>}
      </span>
      <span className="quiet">{KIND_LABELS[kind]}</span>
    </li>
  );
}
