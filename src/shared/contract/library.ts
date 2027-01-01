// What the library screens can ask for. Every channel needs the vault unlocked.

export type MaterialKind = 'slides' | 'handout' | 'lab' | 'quiz' | 'reading' | 'other';

/** One file in a unit's folder. */
export interface Material {
  id: string;
  name: string;
  /** Inside the unit's folder, with '/'. */
  path: string;
  kind: MaterialKind;
  bytes: number;
  modifiedMs: number;
}

export interface Unit {
  id: string;
  courseId: string;
  name: string;
  /** True while its folder cannot be found. */
  missing: boolean;
  materials: Material[];
}

export interface LibraryView {
  /** False while the library folder cannot be read. The rest is then as it was last seen. */
  available: boolean;
  courses: { id: string; name: string; units: Unit[] }[];
  /** How many files are in the library but in no unit. */
  looseFiles: number;
}

export interface SearchHit {
  materialId: string;
  unitId: string;
  name: string;
  unitName: string;
  /** Null if only the name matched. */
  snippet: string | null;
}

/** How long a search can be, in characters. */
export const MAX_SEARCH = 200;

export interface LibraryInvoke {
  'library:get': [void, LibraryView];
  'library:rescan': [void, void];
  'library:addCourse': [{ name: string }, { id: string }];
  'library:addUnit': [{ courseId: string; name: string }, { id: string }];
  /** Only for a unit whose folder is missing. */
  'library:forgetUnit': [{ id: string }, void];
  /** `refused` names what could not be added. */
  'library:addFiles': [{ unitId: string; paths: string[] }, { added: number; refused: string[] }];
  'library:setKind': [{ materialId: string; kind: MaterialKind }, void];
  'library:open': [{ materialId: string }, void];
  'library:preview': [{ materialId: string }, void];
  /** Shows a file or a unit's folder in Finder. */
  'library:reveal': [{ materialId: string } | { unitId: string }, void];
  /** At most 50 files, and `more` if there are others. `stillReading` is how many have not been read yet, so more may turn up. */
  'library:search': [{ text: string }, { hits: SearchHit[]; more: boolean; stillReading: number }];
}

export const LIBRARY_CHANNELS: Record<keyof LibraryInvoke, true> = {
  'library:get': true,
  'library:rescan': true,
  'library:addCourse': true,
  'library:addUnit': true,
  'library:forgetUnit': true,
  'library:addFiles': true,
  'library:setKind': true,
  'library:open': true,
  'library:preview': true,
  'library:reveal': true,
  'library:search': true,
};
