// Whether the window is in class view, and what she has chosen there. It is kept outside the screen,
// because a lock takes the screen away and unlocking brings it back.
import type { ClassViewData } from '../../../../shared/contract/class-view';
import { invoke, messageOf } from '../../api';
import { makeStore } from './store';
import { forgetTimer, takeUp } from './timer-state';

export const TOOLS = ['Timer', 'Pick a name', 'Groups', 'Seats'] as const;

export interface Visit {
  tool: (typeof TOOLS)[number];
  /** The ids of those who are away today. */
  absent: ReadonlySet<string>;
  picked: string | null;
  size: { by: 'size' | 'count'; typed: string };
  /** True once groups were made on this visit. Those that are there before are from last time. */
  grouped: boolean;
  /** Seen by her at the front, and not by the class. */
  fromFront: boolean;
}

const NEW_VISIT: Visit = {
  tool: 'Timer',
  absent: new Set(),
  picked: null,
  size: { by: 'size', typed: '4' },
  grouped: false,
  fromFront: false,
};
const visit = makeStore(NEW_VISIT);
export const useVisit = visit.use;
export const changeVisit = (change: Partial<Visit>) => visit.set({ ...visit.get(), ...change });

export interface Shown {
  classId: string;
  data: ClassViewData;
}

/**
 * The class that is shown, or null outside class view. Until the main process has said which, it is
 * 'unknown' and nothing may be drawn: the projector may be on. With `trouble`, class view may be on and
 * cannot be shown, and only a click of hers leads to the rest of the app.
 */
const place = makeStore<Shown | { trouble: string } | null | 'unknown'>('unknown');
export const usePlace = place.use;
/** True also while it is not known. */
export const mayBeOnProjector = () => place.get() !== null;

/** Changes at every lock. An answer to a question from before one counts for nothing. */
let turn = 0;

/** To be called at a lock. The names go, and what she chose stays. */
export function forgetPlace() {
  turn++;
  place.set('unknown');
}

function endVisit() {
  forgetTimer();
  visit.set(NEW_VISIT);
}

/** To be called once the data is open, and to try again. */
export async function findPlace() {
  place.set('unknown');
  const own = ++turn;
  try {
    const current = await invoke('classView:current', undefined);
    if (own !== turn) return;
    if (current) {
      takeUp(current.endsAt);
      await enterClassView(current.classId);
    } else {
      endVisit();
      place.set(null);
    }
  } catch (thrown) {
    // Whatever it was, a class that is gone too: she may be at the projector, so the visit does not end by itself.
    if (own === turn) place.set({ trouble: messageOf(thrown) });
  }
}

/** Class view is on in the main process before there is a name here to draw. */
export async function enterClassView(classId: string) {
  const own = turn;
  const data = await invoke('classView:enter', { classId });
  if (own === turn) place.set({ classId, data });
}

/** `goToday` opens Today behind it, before it is taken away. */
export async function leaveClassView(goToday: () => Promise<void>) {
  const own = turn;
  await invoke('classView:leave', undefined);
  endVisit();
  await goToday();
  // After a lock, the next unlock asks anew.
  if (own === turn) place.set(null);
}
