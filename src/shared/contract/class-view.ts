// Class view. Every channel needs the vault unlocked. What all but classView:getPrivate answer may be
// on the projector, so it holds nothing about a student beyond the shown name.
import type { GroupSize, Member } from '../class-view/groups';

export interface ClassViewData {
  className: string;
  /** Whether the students are made up, which the screen then says. */
  practice: boolean;
  rows: number;
  cols: number;
  students: { id: string; shownName: string; seat: { row: number; col: number } | null }[];
  groups: Member[];
}

export interface ClassViewInvoke {
  'classView:enter': [{ classId: string }, ClassViewData];
  /** `endsAt` is when the timer that is running ends, for a page that was not there when it was started. */
  'classView:current': [void, { classId: string; endsAt: string | null } | null];
  'classView:leave': [void, void];
  /** `here` leaves out who is away. Without it, everyone is here. */
  'classView:pick': [{ classId: string; here?: string[] }, { studentId: string } | null];
  'classView:makeGroups': [{ classId: string; size: GroupSize; here: string[] }, { members: Member[]; allKeptApart: boolean }];
  /** An ISO moment, at most 90 minutes ahead. Null at a pause or a stop. */
  'classView:timer': [{ endsAt: string | null }, void];
  'classView:getPrivate': [{ classId: string }, { keepApart: [string, string][]; roles: string[] }];
  'classView:setPrivate': [{ classId: string; keepApart: [string, string][]; roles: string[] }, void];
}

export const CLASS_VIEW_CHANNELS: Record<keyof ClassViewInvoke, true> = {
  'classView:enter': true,
  'classView:current': true,
  'classView:leave': true,
  'classView:pick': true,
  'classView:makeGroups': true,
  'classView:timer': true,
  'classView:getPrivate': true,
  'classView:setPrivate': true,
};
