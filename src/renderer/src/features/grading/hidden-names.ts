// "Hide names" on the scoring screens: one switch for both ways of scoring, off each time the app starts.
// It is kept over a lock.
import { useSyncExternalStore } from 'react';
import type { StudentRef } from '../../../../shared/people/types';
import { on } from '../../api';
import { clearBanner, showBanner } from '../../components/Banners';
import { mayBeOnProjector } from '../class-view/visit';
import type { Sentence } from './sheet-store';

const BANNER = 'grading-lost';

let hidden = false;
const listeners = new Set<() => void>();
/** What the banner says was lost, kept so that it can be worded again when the switch turns. */
let lost: { student: StudentRef | undefined; say: Sentence } | null = null;

export const calledBy = (student: StudentRef | undefined) =>
  (hidden ? student?.code : student?.name) ?? 'a student';

const draw = () => lost && showBanner(BANNER, lost.say(calledBy(lost.student)), lost.student?.practice ?? false);

export function tellLost(student: StudentRef | undefined, say: Sentence): void {
  lost = { student, say };
  draw();
}

export function setNamesHidden(next: boolean): void {
  hidden = next;
  draw();
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useNamesHidden = () => useSyncExternalStore(subscribe, () => hidden);

// As the banners of saves that were lost: gone at the next lock, unless that comes in class view, where it has
// not been seen. It then stays, and names nobody.
on('vault:state', ({ state }) => {
  if (state !== 'locked') return;
  const text = lost?.say(calledBy(undefined));
  // Let go of in any case: the sentence is made by the score sheet, and would keep its names in memory.
  lost = null;
  if (!mayBeOnProjector()) clearBanner(BANNER);
  else if (text) showBanner(BANNER, text);
});
