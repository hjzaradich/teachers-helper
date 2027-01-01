// What the library screens can ask for. Every channel needs the vault unlocked.

export type MaterialKind = 'slides' | 'handout' | 'lab' | 'quiz' | 'reading' | 'other';

/** One file in a unit's folder. */
export interface Material {
  id: string;
  name: string;
  /** Inside the unit's folder, with '/'. As on the disk, so not to be shown. */
  path: string;
  /** The names of the folders it is in, inside the unit's folder, as Finder shows them. */
  folders: string[];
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
  /** Units in two courses can have the same name. */
  courseName: string;
  /** Null if only the name matched. */
  snippet: string | null;
}

export interface SearchAnswer {
  /** At most 50. */
  hits: SearchHit[];
  /** True if there are others. */
  more: boolean;
  /**
   * True if text that was read could not be searched just now, such as while the process that does it is busy or
   * starting again. Files are then missing here that a later answer will have.
   */
  incomplete: boolean;
  /** True until the library folder has been looked through once. */
  looking: boolean;
  /** How many files are still to be read, so more may turn up. */
  stillReading: number;
  /** True if no file is read or searched inside any more until the app is started again. */
  readerDown: boolean;
  /** How many files the disk did not give, such as those still in iCloud. They are not in `stillReading`. */
  notRead: number;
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
  /** Shows a file, a unit's folder or the library folder in Finder. */
  'library:reveal': [{ materialId: string } | { unitId: string } | { library: true }, void];
  'library:search': [{ text: string }, SearchAnswer];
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
