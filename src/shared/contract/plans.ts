// What the screens for lesson outlines and question sets can ask for. Every channel needs the vault unlocked.
import type { LessonOutline, QuestionSet } from '../draft-formats';

/** An outline or a question set that she has approved. */
export interface PlanInfo {
  id: string;
  unitId: string | null;
  title: string;
  updatedAt: string;
}

/** One of them with its content. */
export interface Plan<Content> extends PlanInfo {
  /** The last whole version. Printing, slides and the export use this one. */
  content: Content;
  /** What she has typed since, if it does not fit the schema yet, such as a new segment without a title. Otherwise null. */
  unfinished: unknown;
  /** What the unfinished edit needs, in a sentence. Null if there is none. */
  missing: string | null;
}

/**
 * What fits becomes the new whole version, and `missing` is null. Anything else is kept as unfinished, and `missing`
 * says in a sentence what it needs.
 */
export type PlanSaved = { missing: string | null };

export interface PlansInvoke {
  /** By title. */
  'outlines:list': [void, PlanInfo[]];
  /** `classMinutes` is how long her class is, if the request said so. */
  'outlines:get': [{ id: string }, Plan<LessonOutline> & { classMinutes: number | null }];
  'outlines:save': [{ id: string; unitId: string | null; content: unknown }, PlanSaved];
  'outlines:delete': [{ id: string }, void];
  /** `savedAs` is null if it was printed, or if she closed the window without saving. */
  'outlines:print': [{ id: string; to: 'printer' | 'file' }, { savedAs: string | null }];
  /** By title. */
  'questions:list': [void, PlanInfo[]];
  'questions:get': [{ id: string }, Plan<QuestionSet>];
  'questions:save': [{ id: string; unitId: string | null; content: unknown }, PlanSaved];
  'questions:delete': [{ id: string }, void];
  /** `savedAs` as above. Without `answers`, it is the copy for students. */
  'questions:print': [{ id: string; answers: boolean; to: 'printer' | 'file' }, { savedAs: string | null }];
}

export const PLANS_CHANNELS: Record<keyof PlansInvoke, true> = {
  'outlines:list': true,
  'outlines:get': true,
  'outlines:save': true,
  'outlines:delete': true,
  'outlines:print': true,
  'questions:list': true,
  'questions:get': true,
  'questions:save': true,
  'questions:delete': true,
  'questions:print': true,
};
