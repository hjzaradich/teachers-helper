// Conference sheets. Every channel needs the vault unlocked.
import type { SheetContent } from '../conference/draft';
import type { StudentRef } from '../people/types';

export interface ConferenceSheet {
  student: StudentRef;
  content: SheetContent;
  /** The scores and missing work it was drafted from. She may take any of them off, and add none. */
  available: Pick<SheetContent, 'trend' | 'missing'>;
  approvedAt: string | null;
  /** The final scores or missing work are no longer what `available` says. */
  outdated: boolean;
  /** It shows work of an assignment that is not final any more, so it can be neither approved nor printed. */
  unfinished: boolean;
}

export interface ConferenceInvoke {
  'conference:list': [{ classId: string }, { student: StudentRef; state: 'none' | 'draft' | 'approved'; outdated: boolean }[]];
  'conference:get': [{ studentId: string }, ConferenceSheet | null];
  /** Without `replace`, a sheet that is there already is given back as it is. */
  'conference:draft': [{ studentId: string; replace: boolean }, ConferenceSheet];
  /** In one step, for everybody in the class who has no sheet. No other sheet is touched. */
  'conference:draftMissing': [{ classId: string }, { drafted: number }];
  /** Brings in the scores as they are now. Her words and samples stay, and the approval goes. */
  'conference:refresh': [{ studentId: string }, ConferenceSheet];
  'conference:save': [{ studentId: string; content: SheetContent }, void];
  'conference:setApproved': [{ studentId: string; approved: boolean }, void];
  'conference:print': [{ studentIds: string[]; to: 'printer' | 'file' }, { savedAs: string | null }];
}

export const CONFERENCE_CHANNELS: Record<keyof ConferenceInvoke, true> = {
  'conference:list': true,
  'conference:get': true,
  'conference:draft': true,
  'conference:draftMissing': true,
  'conference:refresh': true,
  'conference:save': true,
  'conference:setApproved': true,
  'conference:print': true,
};
