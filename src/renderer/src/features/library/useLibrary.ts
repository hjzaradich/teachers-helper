import { useQuery } from '../../hooks/useQuery';

// 'library' is no table. It says that the folder came or went, or the number of loose files changed.
export const LIBRARY_CHANGES = ['course', 'unit', 'material', 'library'];

/** All courses, units and files, kept as they are on the disk. */
export const useLibrary = () => useQuery('library:get', undefined, LIBRARY_CHANGES);

export const filesText = (count: number) => (count === 1 ? '1 file' : `${count} files`);
