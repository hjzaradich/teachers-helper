import type { KeyboardEvent, MouseEvent } from 'react';
import { invoke } from '../../api';
import { useAction } from '../../hooks/useAction';

/**
 * Makes a list item of one file. It takes the keys and the double click that Finder has for a file. `helpId` names
 * the text that tells her.
 */
export function useFileRow(materialId: string, helpId: string) {
  const { error, run } = useAction();
  const open = () => void run(() => invoke('library:open', { materialId }));
  const preview = () => void run(() => invoke('library:preview', { materialId }));

  const onKeyDown = (event: KeyboardEvent) => {
    // In a menu, button or link in the row, keys do what they always do.
    if (event.target !== event.currentTarget) return;
    if (event.metaKey || event.ctrlKey || event.altKey || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault(); // Space would scroll the page
    if (event.repeat) return;
    if (event.key === 'Enter') open();
    else preview();
  };
  const onDoubleClick = (event: MouseEvent) => {
    if (!(event.target as Element).closest('select, button, a')) open();
  };

  return { error, run, row: { tabIndex: 0, 'aria-describedby': helpId, onKeyDown, onDoubleClick } };
}

/** What `helpId` has to say. */
export const FILE_HELP = 'Press Enter or double-click to open a file. Press Space to preview it.';
