import { useEffect, useRef, useState } from 'react';
import { Link, Route, Routes } from 'react-router';
import type { LibraryView, Unit } from '../../../../shared/contract/library';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { PlansPanel } from '../plans/PlansPanel';
import { addToUnit } from './adding';
import { AddForm } from './AddForm';
import { AddingText } from './AddingText';
import { ForgetUnit } from './ForgetUnit';
import { NoLibrary } from './NoLibrary';
import { Search } from './Search';
import { ShowLibrary } from './ShowLibrary';
import { UnitScreen } from './UnitScreen';
import { useFileDrop } from './useFileDrop';
import { filesText, useLibrary } from './useLibrary';
import './style.css';

/** All units, and the page of each. */
export function Library() {
  return (
    <Routes>
      <Route index element={<AllUnits />} />
      <Route path=":id" element={<UnitScreen />} />
    </Routes>
  );
}

function AllUnits() {
  const { data, error } = useLibrary();
  const [newCourse, setNewCourse] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [beside, setBeside] = useState(false); // the last drop was not on a unit
  const over = useFileDrop((files, on) => {
    const unitId = unitAt(on);
    setBeside(unitId === undefined);
    // To one without a folder too: the answer then says why nothing was added.
    if (unitId !== undefined) void addToUnit(unitId, files);
  });

  const addCourse = async (name: string) => setNewCourse((await invoke('library:addCourse', { name })).id);

  return (
    <main className="screen library">
      <h1 tabIndex={-1} ref={title}>
        Units
      </h1>
      <p className="help">
        Your courses and units are ordinary folders, so you can also arrange them in Finder. Each folder in your library
        is a course, and each folder inside a course is a unit. This folder is for teaching materials, not student work.
      </p>
      <div className="adding">
        <ErrorText text={beside ? 'Drop the files on a unit.' : null} />
      </div>
      <ErrorText text={error} />
      {data && (
        <>
          {!data.available && <NoLibrary />}
          {data.available && data.looseFiles > 0 && (
            <div className="loose">
              <p>{looseText(data.looseFiles)}</p>
              <ShowLibrary />
            </div>
          )}
          {data.courses.length > 0 && (
            <Search>
              {data.courses.map((course) => (
                <Course
                  key={course.id}
                  course={course}
                  available={data.available}
                  isNew={course.id === newCourse}
                  over={over ? unitAt(over) : undefined}
                  // The button goes with its unit, so focus needs somewhere to go.
                  onForgotten={() => title.current?.focus()}
                />
              ))}
              {data.available && (
                <section className="panel">
                  <h2>Another course</h2>
                  <AddForm label="New course" button="Add course" onAdd={addCourse} />
                </section>
              )}
            </Search>
          )}
          {data.available && data.courses.length === 0 && (
            <section className="start">
              <h2>Start with a course</h2>
              <p>
                Type the name of a class you teach, such as Biology. It gets a folder in your library. Next you add its
                units, and put your files in them.
              </p>
              <AddForm label="New course" button="Add course" onAdd={addCourse} autoFocus />
              {/* Beside loose files it is there already. */}
              {data.looseFiles === 0 && (
                <div className="or-finder">
                  <p>Or make the folders yourself, or move in ones you have.</p>
                  <ShowLibrary />
                </div>
              )}
            </section>
          )}
          <PlansPanel unitId={null} />
        </>
      )}
    </main>
  );
}

function looseText(count: number): string {
  return count === 1
    ? '1 file is not in a unit folder yet. Move it into one in Finder to see it here. It lies directly in your library folder, or in the folder of a course.'
    : `${count} files are not in a unit folder yet. Move them into one in Finder to see them here. They lie directly in your library folder, or in the folder of a course.`;
}

/** The id of the unit whose row this is in, if it is in one. */
const unitAt = (element: Element): string | undefined => element.closest<HTMLElement>('[data-unit]')?.dataset.unit;

interface CourseProps {
  course: LibraryView['courses'][number];
  /** False while the library folder cannot be read. Then nothing can be added or forgotten. */
  available: boolean;
  /** She has just added it, and will want to add a unit. */
  isNew: boolean;
  /** The id of the unit that files are held over. */
  over: string | undefined;
  onForgotten(): void;
}

function Course({ course: { id, name, units }, available, isNew, over, onForgotten }: CourseProps) {
  const newUnit = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isNew) newUnit.current?.focus();
  }, [isNew]);

  return (
    <section className="panel" aria-label={name}>
      <h2>{name}</h2>
      {units.length > 0 && (
        <ul className="rows">
          {units.map((unit) => (
            <UnitRow key={unit.id} unit={unit} available={available} isOver={unit.id === over} onForgotten={onForgotten} />
          ))}
        </ul>
      )}
      {available && (
        <AddForm
          label={`New unit in ${name}`}
          button="Add unit"
          field={newUnit}
          onAdd={async (unit) => void (await invoke('library:addUnit', { courseId: id, name: unit }))}
        />
      )}
    </section>
  );
}

interface UnitRowProps extends Pick<CourseProps, 'available' | 'onForgotten'> {
  unit: Unit;
  /** True while files are held over it. */
  isOver: boolean;
}

function UnitRow({ unit, available, isOver, onForgotten }: UnitRowProps) {
  const ready = isOver && available && !unit.missing;
  return (
    <li data-unit={unit.id} className={ready ? 'ready' : undefined}>
      <div className="row">
        <Link to={`/teaching/units/${unit.id}`} draggable={false}>
          {unit.name}
        </Link>
        {!unit.missing && <span className="quiet">{ready ? 'Drop to add' : filesText(unit.materials.length)}</span>}
        {unit.missing && !available && <span className="quiet">Folder missing</span>}
      </div>
      <AddingText unitId={unit.id} />
      {unit.missing && available && <ForgetUnit unit={unit} onForgotten={onForgotten} />}
    </li>
  );
}
