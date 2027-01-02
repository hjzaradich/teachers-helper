import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { paletteLabels } from '../../../../shared/people/labels';
import { useQuery } from '../../hooks/useQuery';
import { ROUTES, TEACHING_PLACES, useAddPaletteCommands } from '../../routes';

// What the box has by itself. A class may not be called the same in it.
const FIND_NOTES = 'Find notes';
const TAKEN: string[] = [...[...ROUTES, ...TEACHING_PLACES].map(({ label }) => label), FIND_NOTES, 'Lock'];

/** Always on the page while unlocked, to add finding notes, classes and students to the search box. Draws nothing. */
export function Palette() {
  const { data: classes } = useQuery('classes:list', undefined, ['class']);
  const { data: students } = useQuery('students:list', undefined, ['student', 'enrolment', 'class']);
  const navigate = useNavigate();
  useAddPaletteCommands(
    useMemo(() => {
      const labels = paletteLabels(TAKEN, (classes ?? []).map(({ name }) => name), students ?? []);
      const command = (id: string, label: string, to: string) => ({
        id,
        label,
        run: () => void navigate(to),
        onlyWhenTyped: true,
      });
      return [
        { id: 'find notes', label: FIND_NOTES, run: () => void navigate('/classes/notes') },
        ...(classes ?? []).map(({ id }, i) => command(`class ${id}`, labels.classes[i]!, `/classes/${id}`)),
        ...(students ?? []).map(({ id }, i) => command(`student ${id}`, labels.students[i]!, `/classes/students/${id}`)),
      ];
    }, [classes, students, navigate]),
  );
  return null;
}
