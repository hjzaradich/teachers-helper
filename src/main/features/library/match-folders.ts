import { nameBefore, sameOnDisk } from './folders';

// Which folder on the disk is which unit or course. Labs and tasks hang on the answer.

interface Listed {
  path: string;
  bytes: number;
}

export interface KnownFolder {
  folder: string;
  files: Listed[];
  /** What an empty one has to look like to be followed, or null if it did not vanish just now. */
  emptyLook: string | null;
}

export interface FoundFolder {
  folder: string;
  files: Listed[];
  /** Paths in it that cannot be read. '' is all of it. */
  unreadable: string[];
  emptyLook: string;
}

export interface Matches<K, F> {
  pairs: [K, F][];
  /** Known, and not on the disk. */
  gone: K[];
  /** On the disk, and new. */
  fresh: F[];
  /** On the disk, and perhaps one of `gone`. Nobody can say until all of it can be read. */
  unsure: F[];
}

/**
 * A folder is recognised by its files: a known one is where more than half of its files are. But it keeps its
 * name for as long as the folder there is empty or holds mostly its own files: the others were moved out of it.
 * Where the files say nothing, or nothing clear, the name decides. Empty folders all look alike, so one that is
 * renamed is followed only if `followEmpty`: the library folder was being followed until just now.
 */
export function matchFolders<K extends KnownFolder, F extends FoundFolder>(
  known: K[],
  found: F[],
  followEmpty: boolean,
): Matches<K, F> {
  const evidence = compareFiles<K, F>();
  const pairs: [K, F][] = [];
  let gone = known;
  let fresh = found;
  const pair = (more: [K, F][]) => {
    pairs.push(...more);
    gone = without(gone, more.map(([k]) => k));
    fresh = without(fresh, more.map(([, f]) => f));
  };

  // The same name, unless the files say otherwise.
  const named = pairByName(known, found);
  pair(
    named.filter(([k, f]) => {
      const { most, silent, left } = evidence(k, f);
      return most || silent || left;
    }),
  );
  pair(clearClaims(gone, fresh, evidence));
  // The same name after all: its files were changed, and no other folder has them.
  pair(named.filter(([k, f]) => gone.includes(k) && fresh.includes(f)));
  if (followEmpty) {
    pair(
      onlyMatches(
        gone,
        fresh,
        (k) => (k.files.length === 0 ? k.emptyLook : null),
        (f) => (f.files.length === 0 && f.unreadable.length === 0 ? f.emptyLook : null),
      ),
    );
  }
  const unsure = fresh.filter((f) => gone.some((k) => evidence(k, f).possible));
  return { pairs, gone, fresh: without(fresh, unsure), unsure };
}

/** As `matchFolders`, where the name counts for nothing: for units that left one course and turned up in another. */
export function matchFiles<K extends KnownFolder, F extends FoundFolder>(known: K[], found: F[]): Matches<K, F> {
  const evidence = compareFiles<K, F>();
  const pairs = clearClaims(known, found, evidence);
  const gone = without(known, pairs.map(([k]) => k));
  const left = without(found, pairs.map(([, f]) => f));
  const unsure = left.filter((f) => gone.some((k) => evidence(k, f).possible));
  return { pairs, gone, fresh: without(left, unsure), unsure };
}

/** Each with the one folder that has most of its files, if that folder has those of no other. */
function clearClaims<K, F>(known: K[], found: F[], evidence: (known: K, found: F) => Evidence): [K, F][] {
  const claims = known.flatMap((k) => found.filter((f) => evidence(k, f).most).map((f): [K, F] => [k, f]));
  return claims.filter(([k, f]) => claims.every(([otherK, otherF]) => (otherK === k) === (otherF === f)));
}

/** True if `path` cannot be read, or is in a folder that cannot. */
export function isUnreadable(path: string, unreadable: string[]): boolean {
  const name = sameOnDisk(path);
  return unreadable.map(sameOnDisk).some((at) => at === '' || name === at || name.startsWith(`${at}/`));
}

/** The pairs with the same key that nothing else, on either side, has as well. */
export function onlyMatches<A, B>(
  as: A[],
  bs: B[],
  keyOfA: (a: A) => string | null,
  keyOfB: (b: B) => string | null,
): [A, B][] {
  const inA = groupBy(as, keyOfA);
  const inB = groupBy(bs, keyOfB);
  return [...inA].flatMap(([key, a]): [A, B][] => {
    const b = inB.get(key);
    return key !== null && a.length === 1 && b?.length === 1 ? [[a[0], b[0]]] : [];
  });
}

export function groupBy<T, K>(all: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of all) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

export function without<T>(all: T[], some: T[]): T[] {
  const left = new Set(some);
  return all.filter((item) => !left.has(item));
}

/** By the exact name, then ignoring capitals, then by the name one had before another took it. */
function pairByName<K extends KnownFolder, F extends FoundFolder>(known: K[], found: F[]): [K, F][] {
  const pairs: [K, F][] = [];
  const nameOf: ((folder: string) => string)[] = [(f) => f, sameOnDisk, (f) => sameOnDisk(nameBefore(f))];
  for (const name of nameOf) {
    pairs.push(
      ...onlyMatches(
        without(known, pairs.map(([k]) => k)),
        without(found, pairs.map(([, f]) => f)),
        (k) => name(k.folder),
        (f) => name(f.folder),
      ),
    );
  }
  return pairs;
}

interface Evidence {
  /** More than half of the known files are there, of those that could be seen. */
  most: boolean;
  /** It had no files to look for. */
  silent: boolean;
  /** What is there could be what is left of it: nothing, or mostly files that are known. */
  left: boolean;
  /** It could turn out to be most, once all of it can be read. */
  possible: boolean;
}

function compareFiles<K extends KnownFolder, F extends FoundFolder>(): (known: K, found: F) => Evidence {
  const keyOf = ({ path, bytes }: Listed) => `${sameOnDisk(path)} ${bytes}`;
  const keysIn = new Map<F, Set<string>>();
  const knownKeys = new Map<K, string[]>();
  return (known, found) => {
    if (!keysIn.has(found)) keysIn.set(found, new Set(found.files.map(keyOf)));
    if (!knownKeys.has(known)) knownKeys.set(known, known.files.map(keyOf));
    const there = keysIn.get(found)!;
    const shared = knownKeys.get(known)!.filter((key) => there.has(key)).length;
    const partly = found.unreadable.length > 0;
    const hidden = partly ? known.files.filter(({ path }) => isUnreadable(path, found.unreadable)).length : 0;
    const all = known.files.length;
    return {
      most: shared * 2 > all - hidden,
      silent: all === 0,
      // With nothing to see, it is empty only if all of it could be read. Or the rest is in the part that could not.
      left: found.files.length > 0 ? shared * 2 >= found.files.length : !partly || (hidden > 0 && hidden < all),
      possible: partly && (shared + hidden) * 2 > all,
    };
  };
}
