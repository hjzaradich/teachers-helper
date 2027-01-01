// What the lab screens can ask for. Every channel needs the vault unlocked.
import type { LabContent } from '../content-formats';
import type { LabDraft } from '../labs/draft';
import type { SafetyStep } from '../types';

/** The three procedures in a lab's content. */
export type InquiryLevel = 'full' | 'questionOnly' | 'studentDesigned';

/** A lab planned for a day. */
export interface LabRun {
  id: string;
  labId: string;
  /** YYYY-MM-DD */
  date: string;
  sections: number;
  groupsPerSection: number;
  sparePercent: number;
}

export interface LabSummary {
  id: string;
  title: string;
  topic: string;
  drivingQuestion: string;
  periods: { min: number; max: number };
  /** Null if it is not known. */
  costPerGroup: number | null;
  /** Names only. */
  equipment: string[];
  unitId: string | null;
  unitName: string | null;
  verified: boolean;
  /** How many steps of the safety check are confirmed. */
  safetyDone: number;
}

export interface Lab {
  id: string;
  content: LabContent;
  unitId: string | null;
  source: 'starter' | 'own' | 'claude';
  verified: boolean;
  /** When each step was confirmed, or null. */
  safety: Record<SafetyStep, string | null>;
  runs: LabRun[];
}

export interface SavedLab {
  id: string;
  /** True if steps of the safety check were confirmed and no longer are. */
  safetyReset: boolean;
  /** True if the prep steps changed and a run from today on still has the tasks of the old ones. */
  runsKeepOldPrep: boolean;
}

/** What she has typed in the editor and not saved yet. */
export interface LabEdit {
  draft: LabDraft;
  /** Not there until she picks one. Null is no unit. */
  pickedUnit?: string | null;
  /** The lab as it was when she began. */
  from: LabDraft;
}

export interface KeptLabEdit extends LabEdit {
  /** When she last typed in it, as an ISO time. */
  keptAt: string;
}

export interface LabsInvoke {
  'labs:list': [void, LabSummary[]];
  'labs:get': [{ id: string }, Lab];
  /** Without an id, a new one. */
  'labs:save': [{ id: string | null; content: LabContent; unitId: string | null }, SavedLab];
  'labs:delete': [{ id: string }, void];
  /** An unfinished edit, or null. In this channel and the next two, a null id is a new lab. */
  'labs:getEdit': [{ id: string | null }, KeptLabEdit | null];
  'labs:keepEdit': [{ id: string | null; edit: LabEdit }, void];
  'labs:dropEdit': [{ id: string | null }, void];
  'labs:setVerified': [{ id: string; verified: boolean }, void];
  'labs:confirmSafety': [{ id: string; step: SafetyStep; confirmed: boolean }, void];
  'labs:safetySteps': [void, { key: SafetyStep; title: string; detail: string }[]];
  'labs:equipment': [void, { name: string; owned: boolean }[]];
  'labs:setOwned': [{ name: string; owned: boolean }, void];
  'labs:planRun': [Omit<LabRun, 'id'>, LabRun];
  'labs:moveRun': [{ runId: string; date: string }, void];
  'labs:deleteRun': [{ runId: string }, void];
  /** `savedAs` is null if it was printed, or if she closed the window without saving. */
  'labs:print': [
    | { labId: string; what: 'handout'; level: InquiryLevel; to: 'printer' | 'file' }
    | { labId: string; what: 'notes'; to: 'printer' | 'file' }
    | { runId: string; what: 'prep-sheet'; to: 'printer' | 'file' },
    { savedAs: string | null },
  ];
}

export const LABS_CHANNELS: Record<keyof LabsInvoke, true> = {
  'labs:list': true,
  'labs:get': true,
  'labs:save': true,
  'labs:delete': true,
  'labs:getEdit': true,
  'labs:keepEdit': true,
  'labs:dropEdit': true,
  'labs:setVerified': true,
  'labs:confirmSafety': true,
  'labs:safetySteps': true,
  'labs:equipment': true,
  'labs:setOwned': true,
  'labs:planRun': true,
  'labs:moveRun': true,
  'labs:deleteRun': true,
  'labs:print': true,
};
