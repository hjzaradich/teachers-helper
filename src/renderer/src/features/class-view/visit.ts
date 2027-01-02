// Whether the window is in class view, and what she has chosen there. It is kept outside the screen,
// because a lock takes the screen away and unlocking brings it back.
import type { ClassViewData } from '../../../../shared/contract/class-view';
import { invoke } from '../../api';
import { makeStore } from './store';
import { forgetTimer, takeUp } from './timer';

export const TOOLS = ['Timer', 'Pick a name', 'Groups', 'Seats'] as const;

export interface Visit {
  tool: (typeof TOOLS)[number];
  /** The ids of those who are away today. */
  absent: ReadonlySet<string>;
  picked: string | null;
  size: { by: 'size' | 'count'; typed: string };
  /** True once groups were made on this visit. Those that are there before are from last time. */
  grouped: boolean;
  fromBack: boolean;
}

const NEW_VISIT: Visit = {
  tool: 'Timer',
  absent: new Set(),
  picked: null,
  size: { by: 'size', typed: '4' },
  grouped: false,
  fromBack: false,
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
 * 'unknown' and nothing may be drawn: the projector may be on.
 */
const place = makeStore<Shown | null | 'unknown' | 'failed'>('unknown');
export const usePlace = place.use;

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

/** To be called once the data is open. `goToday` opens Today behind it, for when class view is over. */
export async function findPlace(goToday: () => Promise<void>) {
  const own = ++turn;
  const current = await invoke('classView:current', undefined).catch(() => 'failed' as const);
  if (own !== turn) return;
  if (current === 'failed') return place.set('failed');
  if (current) {
    takeUp(current.endsAt);
    try {
      await enterClassView(current.classId);
    } catch {
      // The class is gone, as after a restore. The main process has turned class view off.
      if (own !== turn) return;
      endVisit();
      await goToday();
      place.set(null);
    }
    return;
  }
  endVisit();
  place.set(null);
}

/** Class view is on in the main process before there is a name here to draw. */
export async function enterClassView(classId: string) {
  const own = turn;
  const data = await invoke('classView:enter', { classId });
  if (own === turn) place.set({ classId, data });
}

export async function leaveClassView(goToday: () => Promise<void>) {
  await invoke('classView:leave', undefined);
  endVisit();
  await goToday();
  place.set(null);
}
