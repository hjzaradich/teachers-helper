import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { labLabels } from '../../../../shared/labs/words';
import { useQuery } from '../../hooks/useQuery';
import { useAddPaletteCommands } from '../../routes';

/** Always on the page while unlocked, to add what the lab kit has to the search box. Draws nothing. */
export function Palette() {
  const { data: labs } = useQuery('labs:list', undefined, ['lab']);
  const navigate = useNavigate();
  useAddPaletteCommands(
    useMemo(
      () =>
        [...labLabels(labs ?? [])].map(([id, label]) => ({
          id: `lab ${id}`,
          label,
          run: () => void navigate(`/teaching/labs/${id}`),
        })),
      [labs, navigate],
    ),
  );
  return null;
}
