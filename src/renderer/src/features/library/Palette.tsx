import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useAddPaletteCommands } from '../../routes';
import { useLibrary } from './useLibrary';

/** Always on the page while unlocked, to add each unit to the search box. Draws nothing. */
export function Palette() {
  const courses = useLibrary().data?.courses;
  const navigate = useNavigate();
  useAddPaletteCommands(
    useMemo(
      () =>
        (courses ?? []).flatMap((course) =>
          course.units.map(({ id, name, missing }) => ({
            id: `unit ${id}`,
            // One that is gone can have the same name as the unit that took its place.
            label: `Unit: ${name} (${course.name})${missing ? ', folder missing' : ''}`,
            run: () => void navigate(`/teaching/units/${id}`),
          })),
        ),
      [courses, navigate],
    ),
  );
  return null;
}
