import { useQuery } from '../../hooks/useQuery';

/** Her units, named with their course, because two courses can have a unit with the same name. Empty if they cannot be listed. */
export function useUnits(): { id: string; label: string }[] {
  const library = useQuery('library:get', undefined, ['course', 'unit']);
  return (library.data?.courses ?? []).flatMap((course) =>
    course.units.map(({ id, name }) => ({ id, label: `${course.name}: ${name}` })),
  );
}
