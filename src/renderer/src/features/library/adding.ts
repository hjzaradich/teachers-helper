import { useEffect, useSyncExternalStore } from 'react';
import { invoke, messageOf } from '../../api';

// Big files take minutes, and she can go to another page meanwhile. So this is not kept in the page of the unit.

interface Adding {
  /** How many files and folders are being added now. */
  underWay: number;
  /** How many were added since nothing was under way, or null if none have ended. */
  added: number | null;
  refused: string[];
  /** Sentences about what went wrong. */
  problems: string[];
}

const NOTHING: Adding = { underWay: 0, added: null, refused: [], problems: [] };
const NOT_ON_DISK =
  'Something you dropped is not a file yet, such as a picture from a web page. Save it on your computer first, then add it.';

const byUnit = new Map<string, Adding>();
const listeners = new Set<() => void>();

const stateOf = (unitId: string) => byUnit.get(unitId) ?? NOTHING;

function change(unitId: string, step: (now: Adding) => Partial<Adding>): void {
  const now = stateOf(unitId);
  byUnit.set(unitId, { ...now, ...step(now) });
  for (const listener of listeners) listener();
}

function listen(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** What is being added to a unit, and how it went. That is forgotten once she has seen it and leaves the page. */
export function useAdding(unitId: string): Adding {
  useEffect(
    () => () => {
      if (stateOf(unitId).underWay === 0) byUnit.delete(unitId);
    },
    [unitId],
  );
  return useSyncExternalStore(listen, () => stateOf(unitId));
}

/** Adds files and folders that she chose or dropped. Those of an earlier call are added first. */
export async function addToUnit(unitId: string, files: File[]): Promise<void> {
  if (stateOf(unitId).underWay === 0) change(unitId, () => NOTHING);
  const found = window.th.pathsOf(files);
  const paths = found.filter((path) => path !== '');
  if (paths.length === 0 || paths.length < found.length) {
    change(unitId, ({ problems }) => ({ problems: [...problems.filter((text) => text !== NOT_ON_DISK), NOT_ON_DISK] }));
  }
  if (paths.length === 0) return;
  change(unitId, ({ underWay }) => ({ underWay: underWay + paths.length }));
  try {
    const result = await invoke('library:addFiles', { unitId, paths });
    change(unitId, ({ added, refused }) => ({
      added: (added ?? 0) + result.added,
      refused: [...refused, ...result.refused],
    }));
  } catch (thrown) {
    change(unitId, ({ problems }) => ({ problems: [...problems, messageOf(thrown)] }));
  } finally {
    change(unitId, ({ underWay }) => ({ underWay: underWay - paths.length }));
  }
}

/** What a screen reader says in passing. */
export function statusText({ underWay, added, refused }: Adding): string {
  if (underWay > 0) return `Adding ${itemsText(underWay)}…`;
  if (added === null) return '';
  if (added > 0) return `${itemsText(added)} added.`;
  return refused.length === 0 ? 'Nothing was added, because it is in this unit already.' : '';
}

const MOST_NAMES = 10;

/** Null if everything went well. */
export function problemText({ refused, problems }: Adding): string | null {
  const sentences = [...problems];
  if (refused.length > 0) {
    const more = refused.length - MOST_NAMES;
    const names = refused.slice(0, MOST_NAMES).join(', ');
    sentences.push(`These could not be added: ${names}${more > 0 ? ` and ${more} more` : ''}`);
  }
  return sentences.join(' ') || null;
}

// A folder counts as one.
const itemsText = (count: number) => (count === 1 ? '1 item' : `${count} items`);
