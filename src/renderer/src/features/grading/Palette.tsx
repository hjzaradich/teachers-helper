import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { distinctLabels } from '../../../../shared/distinct-labels';
import { useQuery } from '../../hooks/useQuery';
import { useAddPaletteCommands } from '../../routes';

/** Always on the page while unlocked, to add what grading has to the search box. Draws nothing. */
export function Palette() {
  const { data: assignments } = useQuery('assignments:list', undefined, ['assignment', 'assignment_class', 'class']);
  const navigate = useNavigate();
  useAddPaletteCommands(
    useMemo(() => {
      const scoring = (assignments ?? []).flatMap((a) =>
        a.classes.map((c) => ({ path: `/grading/${a.id}/${c.id}`, label: `Score ${a.title}, ${c.name}` })),
      );
      const labels = distinctLabels(scoring.map((one) => one.label));
      return [
        { id: 'grading rubrics', label: 'Rubrics', run: () => void navigate('/grading/rubrics') },
        { id: 'grading comments', label: 'Comment bank', run: () => void navigate('/grading/comments') },
        ...scoring.map(({ path }, i) => ({
          id: `score ${path}`,
          label: labels[i]!,
          run: () => void navigate(path),
          onlyWhenTyped: true,
        })),
      ];
    }, [assignments, navigate]),
  );
  return null;
}
