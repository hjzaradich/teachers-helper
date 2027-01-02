// Conference sheets. Every channel needs the vault unlocked.
import type { SheetContent } from '../conference/draft';
import type { StudentRef } from '../people/types';

export interface ConferenceSheet {
  student: StudentRef;
  content: SheetContent;
  approvedAt: string | null;
  outdated: boolean;
}

export interface ConferenceInvoke {
  'conference:list': [{ classId: string }, { student: StudentRef; state: 'none' | 'draft' | 'approved'; outdated: boolean }[]];
  'conference:get': [{ studentId: string }, ConferenceSheet | null];
  'conference:draft': [{ studentId: string }, ConferenceSheet];
  'conference:save': [{ studentId: string; content: SheetContent }, void];
  'conference:setApproved': [{ studentId: string; approved: boolean }, void];
  'conference:print': [{ studentIds: string[]; to: 'printer' | 'file' }, { savedAs: string | null }];
}

export const CONFERENCE_CHANNELS: Record<keyof ConferenceInvoke, true> = {
  'conference:list': true,
  'conference:get': true,
  'conference:draft': true,
  'conference:save': true,
  'conference:setApproved': true,
  'conference:print': true,
};
