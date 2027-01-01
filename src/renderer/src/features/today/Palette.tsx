import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { distinctLabels } from '../../../../shared/distinct-labels';
import { useQuery } from '../../hooks/useQuery';
import { useAddPaletteCommands } from '../../routes';
import { showChecklist } from './Checklists';

const SCREEN = '/today/checklists';

/** Always on the page while unlocked, to add the checklists to the search box. Draws nothing. */
export function Palette() {
  const templates = useQuery('checklists:get', undefined, ['checklist_template']).data?.templates;
  const navigate = useNavigate();
  useAddPaletteCommands(
    useMemo(() => {
      const all = templates ?? [];
      const labels = distinctLabels(all.map(({ title }) => `Checklist: ${title}`));
      return [
        { id: 'checklists', label: 'Checklists', run: () => void navigate(SCREEN) },
        ...all.map(({ id }, i) => ({
          id: `checklist ${id}`,
          label: labels[i]!,
          run: () => void navigate(SCREEN, { state: showChecklist(id) }),
        })),
      ];
    }, [templates, navigate]),
  );
  return null;
}
