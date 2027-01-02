import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { paletteLabels } from '../../../../shared/people/labels';
import { clearBanner, showBanner } from '../../components/Banners';
import { useQuery } from '../../hooks/useQuery';
import { ROUTES, TEACHING_PLACES, useAddPaletteCommands } from '../../routes';
import { useDeletionLeft } from './deletion-left';

// What the box has by itself. A class may not be called the same in it.
const FIND_NOTES = 'Find notes';
const TAKEN: string[] = [...[...ROUTES, ...TEACHING_PLACES].map(({ label }) => label), FIND_NOTES, 'Lock'];

/**
 * Always in the shell while unlocked, and so never in class view. Adds finding notes, classes and students
 * to the search box, and says at the top of the screen if a deletion has not finished. Draws nothing.
 */
export function Palette() {
  const { data: classes } = useQuery('classes:list', undefined, ['class']);
  const { data: students } = useQuery('students:list', undefined, ['student', 'enrolment', 'class']);
  const navigate = useNavigate();
  const { words } = useDeletionLeft();
  useEffect(() => {
    if (words) showBanner('deletion-left', words);
    else if (words === null) clearBanner('deletion-left');
  }, [words]);
  useAddPaletteCommands(
    useMemo(() => {
      const labels = paletteLabels(TAKEN, (classes ?? []).map(({ name }) => name), students ?? []);
      const command = (id: string, label: string, to: string, practice = false) => ({
        id,
        label,
        run: () => void navigate(to),
        onlyWhenTyped: true,
        practice,
      });
      return [
        { id: 'find notes', label: FIND_NOTES, run: () => void navigate('/classes/notes') },
        ...(classes ?? []).map(({ id }, i) => command(`class ${id}`, labels.classes[i]!, `/classes/${id}`)),
        ...(students ?? []).map(({ id, practice }, i) =>
          command(`student ${id}`, labels.students[i]!, `/classes/students/${id}`, practice),
        ),
      ];
    }, [classes, students, navigate]),
  );
  return null;
}
