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
          course.units.map(({ id, name }) => ({
            id: `unit ${id}`,
            label: `Unit: ${name} (${course.name})`,
            run: () => void navigate(`/teaching/units/${id}`),
          })),
        ),
      [courses, navigate],
    ),
  );
  return null;
}
