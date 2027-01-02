import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { distinctLabels } from '../../../../shared/distinct-labels';
import { useQuery } from '../../hooks/useQuery';
import { useAddPaletteCommands } from '../../routes';

/** Always on the page while unlocked, to add the drafts that wait for her to the search box. Draws nothing. */
export function Palette() {
  const { data: drafts } = useQuery('drafts:list', undefined, ['claude_draft']);
  const navigate = useNavigate();
  useAddPaletteCommands(
    useMemo(() => {
      const waiting = (drafts ?? []).filter(({ state }) => state === 'waiting');
      const labels = distinctLabels(waiting.map(({ title }) => `${title} (draft from Claude)`));
      return waiting.map(({ id }, i) => ({ id: `claude draft ${id}`, label: labels[i]!, run: () => void navigate(`/claude-drafts/${id}`) }));
    }, [drafts, navigate]),
  );
  return null;
}
