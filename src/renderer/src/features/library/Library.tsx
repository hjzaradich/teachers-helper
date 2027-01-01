import { useEffect, useRef, useState } from 'react';
import { Link, Route, Routes } from 'react-router';
import type { LibraryView, Unit } from '../../../../shared/contract/library';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { AddForm } from './AddForm';
import { ForgetUnit } from './ForgetUnit';
import { NoLibrary } from './NoLibrary';
import { Search } from './Search';
import { UnitScreen } from './UnitScreen';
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

  const addCourse = async (name: string) => setNewCourse((await invoke('library:addCourse', { name })).id);

  return (
    <main className="screen library">
      <h1 tabIndex={-1} ref={title}>
        Units
      </h1>
      <p className="help">
        Your courses and units are ordinary folders, so you can also arrange them in Finder. This folder is for teaching
        materials, not student work.
      </p>
      <ErrorText text={error} />
      {data && (
        <>
          {!data.available && <NoLibrary />}
          {data.available && data.looseFiles > 0 && <p className="loose">{looseText(data.looseFiles)}</p>}
          {data.courses.length > 0 && (
            <Search>
              {data.courses.map((course) => (
                <Course
                  key={course.id}
                  course={course}
                  available={data.available}
                  isNew={course.id === newCourse}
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
            </section>
          )}
        </>
      )}
    </main>
  );
}

function looseText(count: number): string {
  return count === 1
    ? '1 file is not in a unit folder yet. Move it into one in Finder to see it here.'
    : `${count} files are not in a unit folder yet. Move them into one in Finder to see them here.`;
}

interface CourseProps {
  course: LibraryView['courses'][number];
  /** False while the library folder cannot be read. Then nothing can be added or forgotten. */
  available: boolean;
  /** She has just added it, and will want to add a unit. */
  isNew: boolean;
  onForgotten(): void;
}

function Course({ course: { id, name, units }, available, isNew, onForgotten }: CourseProps) {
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
            <UnitRow key={unit.id} unit={unit} available={available} onForgotten={onForgotten} />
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

function UnitRow({ unit, available, onForgotten }: { unit: Unit } & Pick<CourseProps, 'available' | 'onForgotten'>) {
  return (
    <li>
      <div className="row">
        <Link to={`/teaching/units/${unit.id}`} draggable={false}>
          {unit.name}
        </Link>
        {!unit.missing && <span className="quiet">{filesText(unit.materials.length)}</span>}
        {unit.missing && !available && <span className="quiet">Folder missing</span>}
      </div>
      {unit.missing && available && <ForgetUnit unit={unit} onForgotten={onForgotten} />}
    </li>
  );
}
