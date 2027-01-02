// The sheet of one class on one assignment, for each way of scoring. See sheet-store.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { invoke, on } from '../../api';
import { showBanner } from '../../components/Banners';
import { SheetStore } from './sheet-store';

const TABLES = [
  'assignment', 'assignment_class', 'class', 'enrolment', 'student', 'rubric', 'criterion', 'level', 'score',
  'criterion_score', 'comment_use',
];

const tellLost = (message: string) => showBanner('autosave', message);

/** The caller must be keyed by the two ids. */
export function useSheet(assignmentId: string, classId: string) {
  const [store] = useState(() => new SheetStore(assignmentId, classId, invoke, tellLost));
  const view = useSyncExternalStore(store.subscribe, store.view);

  useEffect(() => {
    store.open();
    const stopListening = on('data:changed', ({ tables }) => {
      if (tables.some((table) => TABLES.includes(table))) store.refresh();
    });
    // Leaving a comment saves it, as does pressing Lock from inside one.
    document.addEventListener('focusout', store.flush);
    return () => {
      document.removeEventListener('focusout', store.flush);
      stopListening();
      store.close();
    };
  }, [store]);

  return { store, view };
}
