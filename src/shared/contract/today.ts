// What the Today screens can ask for. Every channel needs the vault unlocked.
import type { RepeatRule, SchoolQuestion } from '../content-formats';
import type { Task } from '../types';

/** Every open task is in exactly one of the lists. */
export interface TodayView {
  /** The day the lists are for, as YYYY-MM-DD. */
  today: string;
  topThree: Task[];
  due: Task[];
  prep: Task[];
  later: Task[];
  done: Task[];
  /** The template is null once it is deleted. */
  checklists: { id: string; templateId: string | null; title: string; done: number; total: number }[];
  school: { answered: number; total: number };
  /** How many drafts from Claude wait for her. */
  drafts: number;
  /** Null when there is nothing to warn about. */
  backup: { lastOkAt: string | null } | null;
}

export interface ChecklistTemplate {
  id: string;
  title: string;
  repeat: RepeatRule;
  items: string[];
  /** True for a starter that she has not been through yet. */
  draft: boolean;
  active: boolean;
  /**
   * Set while it is on and none is in use. `next` is the day the next one starts, or null if the school
   * dates do not say; `passed` then tells whether the date they do give is over.
   */
  waiting: { next: string | null; passed: boolean } | null;
  /**
   * Set while it is on and one is in use. `next` is the day a new one takes its place, or null if the
   * school dates do not say. `atNextUnlock` is true when that day has come already.
   */
  again: { next: string | null; atNextUnlock: boolean } | null;
}

/** One that was started from a template. It keeps its own title and items. */
export interface Checklist {
  id: string;
  /** Null once the template is deleted. */
  templateId: string | null;
  title: string;
  /** YYYY-MM-DD */
  startedOn: string;
  closed: boolean;
  items: { id: string; text: string; done: boolean }[];
}

/** Days as YYYY-MM-DD. */
export interface SchoolDates {
  firstDay: string | null;
  lastDay: string | null;
  gradingPeriods: string[];
}

export interface TodayInvoke {
  'today:get': [void, TodayView];
  'checklists:get': [void, { templates: ChecklistTemplate[]; open: Checklist[] }];
  'checklists:history': [{ templateId: string }, Checklist[]];
  /** Without an id, a new one. */
  'checklists:saveTemplate': [{ id: string | null; title: string; repeat: RepeatRule; items: string[] }, { id: string }];
  'checklists:deleteTemplate': [{ id: string }, void];
  'checklists:setActive': [{ id: string; active: boolean }, void];
  'checklists:startNow': [{ templateId: string }, void];
  'checklists:setItemDone': [{ itemId: string; done: boolean }, void];
  'checklists:makeTask': [{ itemId: string; dueDate: string | null }, Task];
  'schoolDates:get': [void, SchoolDates];
  'schoolDates:set': [SchoolDates, void];
  'school:get': [void, (SchoolQuestion & { answer: string })[]];
  'school:setAnswer': [{ key: SchoolQuestion['key']; answer: string }, void];
  /** `savedAs` is null if it was printed, or if she closed the window without saving. */
  'dataSummary:print': [{ to: 'printer' | 'file' }, { savedAs: string | null }];
}

export const TODAY_CHANNELS: Record<keyof TodayInvoke, true> = {
  'today:get': true,
  'checklists:get': true,
  'checklists:history': true,
  'checklists:saveTemplate': true,
  'checklists:deleteTemplate': true,
  'checklists:setActive': true,
  'checklists:startNow': true,
  'checklists:setItemDone': true,
  'checklists:makeTask': true,
  'schoolDates:get': true,
  'schoolDates:set': true,
  'school:get': true,
  'school:setAnswer': true,
  'dataSummary:print': true,
};
