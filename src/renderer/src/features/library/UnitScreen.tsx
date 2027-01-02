import { useId, type ChangeEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Unit } from '../../../../shared/contract/library';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { AskLinks } from '../handoff/ask/AskLinks';
import { PlansPanel } from '../plans/PlansPanel';
import { addToUnit } from './adding';
import { AddingText } from './AddingText';
import { FileRow } from './FileRow';
import { ForgetUnit } from './ForgetUnit';
import { NoLibrary } from './NoLibrary';
import { useFileDrop } from './useFileDrop';
import { FILE_HELP } from './useFileRow';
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
        <Link to={ALL_UNITS}>Back to units</Link>
      </p>
      {error && !data && <h1>Unit</h1>}
      <ErrorText text={error} />
      {data && !unit && (
        <>
          <h1>Unit</h1>
          <p>This unit is no longer in your library.</p>
        </>
      )}
      {course && unit && <OneUnit courseName={course.name} unit={unit} available={data!.available} />}
    </main>
  );
}

function OneUnit({ courseName, unit, available }: { courseName: string; unit: Unit; available: boolean }) {
  const { error, run } = useAction();
  const navigate = useNavigate();
  const helpId = useId();
  const hasFolder = available && !unit.missing;
  // Without a folder too: the answer then says why nothing was added.
  const isOver = useFileDrop((files) => void addToUnit(unit.id, files)) !== null;

  return (
    <>
      <div className="row">
        <h1>{unit.name}</h1>
        {hasFolder && (
          <div className="unit-actions">
            <AddFiles unitId={unit.id} />
            <button type="button" onClick={() => void run(() => invoke('library:reveal', { unitId: unit.id }))}>
              Show in Finder
            </button>
          </div>
        )}
      </div>
      <p className="quiet">{courseName}</p>
      <ErrorText text={error} />
      <AddingText unitId={unit.id} />
      {!available && <NoLibrary />}
      {available && unit.missing && <ForgetUnit unit={unit} onForgotten={() => void navigate(ALL_UNITS)} />}
      {hasFolder && (
        <p className="help">
          {unit.materials.length === 0 && 'No files yet. '}
          Drop files or folders anywhere on this page to add them. They are copied, so the originals stay where they are.
        </p>
      )}
      {unit.materials.length > 0 && (
        <>
          <p className="help" id={helpId}>
            {FILE_HELP}
          </p>
          <ul className="rows files" aria-label="Files">
            {unit.materials.map((material) => (
              <FileRow key={material.id} material={material} helpId={helpId} />
            ))}
          </ul>
        </>
      )}
      <PlansPanel unitId={unit.id} />
      <AskLinks unitId={unit.id} />
      {isOver && hasFolder && (
        <div className="drop-ready">
          <p>Drop to add to {unit.name}</p>
        </div>
      )}
    </>
  );
}

/** Looks like a button, and is the system's own way to choose files. */
function AddFiles({ unitId }: { unitId: string }) {
  const choose = ({ currentTarget: input }: ChangeEvent<HTMLInputElement>) => {
    const files = [...(input.files ?? [])];
    input.value = ''; // so that the same file can be chosen again
    if (files.length > 0) void addToUnit(unitId, files);
  };
  return (
    <label className="add-files">
      Add files…
      <input type="file" multiple onChange={choose} />
    </label>
  );
}
