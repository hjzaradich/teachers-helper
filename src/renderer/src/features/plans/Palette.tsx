import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { distinctLabels } from '../../../../shared/distinct-labels';
import { useQuery } from '../../hooks/useQuery';
import { useAddPaletteCommands } from '../../routes';

/** Always on the page while unlocked, to add outlines and question sets to the search box. Draws nothing. */
export function Palette() {
  const { data: outlines } = useQuery('outlines:list', undefined, ['lesson_outline']);
  const { data: questions } = useQuery('questions:list', undefined, ['question_set']);
  const navigate = useNavigate();
  useAddPaletteCommands(
    useMemo(() => {
      const plans = [
        ...(outlines ?? []).map(({ id, title }) => ({ path: `/teaching/outlines/${id}`, label: `${title} (lesson outline)` })),
        ...(questions ?? []).map(({ id, title }) => ({ path: `/teaching/questions/${id}`, label: `${title} (questions)` })),
      ];
      const labels = distinctLabels(plans.map(({ label }) => label));
      return plans.map(({ path }, i) => ({ id: path, label: labels[i]!, run: () => void navigate(path) }));
    }, [outlines, questions, navigate]),
  );
  return null;
}
