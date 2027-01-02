// What to say about a deletion of all student data that has not finished.
import { useQuery } from '../../hooks/useQuery';

const WHAT = {
  backups: 'Old backups may still hold student data.',
  copies: 'Old copies on this Mac may still hold student data.',
};

const said = (left: keyof typeof WHAT) =>
  `Deleting all student data has not finished. ${WHAT[left]} To finish, open Settings, Student data.`;

/** `words` is null when nothing is owed, and undefined until that is known. */
export function useDeletionLeft(): { left: keyof typeof WHAT | null; words: string | null | undefined } {
  const { data } = useQuery('students:deletionLeft', undefined, ['app_value']);
  const left = data?.left ?? null;
  return { left, words: data && (left ? said(left) : null) };
}
