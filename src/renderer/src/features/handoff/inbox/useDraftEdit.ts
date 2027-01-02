import { useEffect, useState } from 'react';
import type { Draft } from '../../../../../shared/contract/handoff';
import { invoke } from '../../../api';
import { showBanner } from '../../../components/Banners';
import type { DraftEdit } from '../DraftViews';
import { draftSaver } from './draft-saver';

/** The page is gone, so the top of the screen says it. The same words and place as in `useAutoSave`. */
const tellLost = (message: string) => showBanner('autosave', `What you typed last was not saved. ${message}`);

/**
 * What she changes in a draft. It is saved 800 ms after the first unsaved letter, when she leaves a field and when
 * the page goes. Once she has changed something, the page shows that and no longer what is stored. The caller is
 * made anew for another draft.
 */
export function useDraftEdit({ id, content, leftOut }: Draft) {
  const [edit, setEdit] = useState<DraftEdit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saver] = useState(() =>
    draftSaver(id, (next) => invoke('drafts:save', { id, ...next }), setError, tellLost),
  );

  useEffect(() => {
    saver.enter();
    document.addEventListener('focusout', saver.flush);
    return () => {
      document.removeEventListener('focusout', saver.flush);
      saver.leave();
    };
  }, [saver]);

  const change = (next: DraftEdit) => {
    setEdit(next);
    saver.change(next);
  };
  return { shown: edit ?? { content, leftOut }, change, saver, error };
}
