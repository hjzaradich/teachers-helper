import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useAddPaletteCommands } from '../../routes';
import { SEARCH_FILES } from './Search';
import { useLibrary } from './useLibrary';

/** Always on the page while unlocked, to add the units and the search inside files to the search box. Draws nothing. */
export function Palette() {
  const courses = useLibrary().data?.courses;
  const navigate = useNavigate();
  useAddPaletteCommands(
    useMemo(() => {
      if (!courses || courses.length === 0) return []; // there is nothing to search either
      const units = courses.flatMap((course) =>
        course.units.map(({ id, name, missing }) => ({
          id: `unit ${id}`,
          // One that is gone can have the same name as the unit that took its place.
          label: `Unit: ${name} (${course.name})${missing ? ', folder missing' : ''}`,
          run: () => void navigate(`/teaching/units/${id}`),
        })),
      );
      const searchFiles = {
        id: 'search-files',
        label: 'Search inside files',
        run: () => void navigate('/teaching/units', { state: SEARCH_FILES }),
      };
      // The search box takes equal labels for one. Two units that are gone can have the same.
      const times = new Map<string, number>();
      const numbered = units.map((command) => {
        const time = (times.get(command.label) ?? 0) + 1;
        times.set(command.label, time);
        return time === 1 ? command : { ...command, label: `${command.label} (${time})` };
      });
      return [searchFiles, ...numbered];
    }, [courses, navigate]),
  );
  return null;
}
