import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { distinctLabels } from '../../../../shared/distinct-labels';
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
      // Two units that are gone can have the same.
      const labels = distinctLabels(units.map(({ label }) => label));
      return [searchFiles, ...units.map((command, i) => ({ ...command, label: labels[i]! }))];
    }, [courses, navigate]),
  );
  return null;
}
