// What to say about a deletion of all student data that has not finished.
import { useQuery } from '../../hooks/useQuery';

const SAID = {
  backups:
    'Deleting all student data has not finished. Old backups may still hold student data. To finish, open Settings, Student data, and press Delete all student data again, with Delete those backups too ticked.',
  copies:
    'Deleting all student data has not finished. Old copies on this Mac may still hold student data. To finish, open Settings, Student data, and press Delete all student data again.',
};

/** `words` is null when nothing is owed, and undefined until that is known. */
export function useDeletionLeft(): { left: keyof typeof SAID | null; words: string | null | undefined } {
  const { data } = useQuery('students:deletionLeft', undefined, ['app_value']);
  const left = data?.left ?? null;
  return { left, words: data && (left ? SAID[left] : null) };
}
