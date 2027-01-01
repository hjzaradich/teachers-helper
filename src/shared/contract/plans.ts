// What the screens for lesson outlines and question sets can ask for. Every channel needs the vault unlocked.
import type { LessonOutline, QuestionSet } from '../draft-formats';

/** An outline or a question set that she has approved. */
export interface PlanInfo {
  id: string;
  unitId: string | null;
  title: string;
  updatedAt: string;
}

export interface PlansInvoke {
  /** By title. */
  'outlines:list': [void, PlanInfo[]];
  'outlines:get': [{ id: string }, PlanInfo & { content: LessonOutline }];
  'outlines:save': [{ id: string; unitId: string | null; content: LessonOutline }, void];
  'outlines:delete': [{ id: string }, void];
  /** `savedAs` is null if it was printed, or if she closed the window without saving. */
  'outlines:print': [{ id: string; to: 'printer' | 'file' }, { savedAs: string | null }];
  /** By title. */
  'questions:list': [void, PlanInfo[]];
  'questions:get': [{ id: string }, PlanInfo & { content: QuestionSet }];
  'questions:save': [{ id: string; unitId: string | null; content: QuestionSet }, void];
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
