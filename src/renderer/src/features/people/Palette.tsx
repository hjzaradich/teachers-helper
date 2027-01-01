import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '../../hooks/useQuery';
import { useAddPaletteCommands } from '../../routes';

/** Always on the page while unlocked, to add classes to the search box. Draws nothing. */
export function Palette() {
  const { data: classes } = useQuery('classes:list', undefined, ['class']);
  const navigate = useNavigate();
  useAddPaletteCommands(
    useMemo(
      () =>
        (classes ?? []).map(({ id, name }) => ({
          id: `class ${id}`,
          label: name,
          run: () => void navigate(`/classes/${id}`),
          onlyWhenTyped: true,
        })),
      [classes, navigate],
    ),
  );
  return null;
}
