import { useQuery } from './useQuery';

/**
 * Her units for a menu, named with their course, because two courses can have a unit with the same name. Undefined
 * until they are listed, and if they cannot be.
 */
export function useUnits(): { id: string; label: string }[] | undefined {
  const library = useQuery('library:get', undefined, ['course', 'unit']);
  return library.data?.courses.flatMap((course) =>
    course.units.map(({ id, name, missing }) => ({
      id,
      label: `${course.name}: ${name}${missing ? ', folder missing' : ''}`,
    })),
  );
}
