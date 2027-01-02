// Rubrics, assignments, scores and the comment bank. Every channel needs the vault unlocked.
import type { Criterion } from '../grading/percent';
import type { CommentKind, ScoreStatus, StudentRef } from '../people/types';

export interface Rubric {
  id: string;
  title: string;
  draft: boolean;
  criteria: Criterion[];
}

export interface RubricInput {
  id: string | null;
  title: string;
  criteria: {
    id: string | null;
    name: string;
    weight: number;
    levels: { id: string | null; points: number; description: string }[];
  }[];
}

/** A rubric in the editor, with numbers as she typed them. */
export interface RubricDraft {
  title: string;
  criteria: {
    id: string | null;
    name: string;
    weight: string;
    levels: { id: string | null; points: string; description: string }[];
  }[];
}

/** What she typed and has not saved, and the rubric as it was when she began. */
export interface RubricEdit {
  draft: RubricDraft;
  from: RubricDraft;
}

export interface KeptRubricEdit extends RubricEdit {
  keptAt: string;
}

export interface AssignmentSummary {
  id: string;
  title: string;
  day: string;
  practice: boolean;
  classes: { id: string; name: string; final: boolean; counts: Record<ScoreStatus, number> }[];
}

export interface CommentUse {
  id: string;
  criterionId: string | null;
  commentId: string | null;
  kind: CommentKind | null;
  topic: string | null;
  text: string;
}

export interface ScoreEntry {
  student: StudentRef;
  status: ScoreStatus;
  late: boolean;
  levels: Record<string, string>;
  comments: CommentUse[];
  percent: number | null;
}

export interface ScoreSheet {
  assignmentId: string;
  classId: string;
  title: string;
  className: string;
  practice: boolean;
  final: boolean;
  rubric: Rubric;
  /** In class order. */
  entries: ScoreEntry[];
}

export interface BankComment {
  id: string;
  kind: CommentKind;
  topic: string;
  text: string;
  unit: string;
  draft: boolean;
}

export interface GradingInvoke {
  /** Templates only, not the copies that assignments use. */
  'rubrics:list': [void, Rubric[]];
  /** `assignment` is the one whose copy this is. With `wordingOnly`, scores exist for it in some class. */
  'rubrics:get': [
    { id: string },
    { rubric: Rubric; assignment: { id: string; title: string } | null; wordingOnly: boolean },
  ];
  'rubrics:save': [RubricInput, { id: string }];
  'rubrics:delete': [{ id: string }, void];
  'rubrics:accept': [{ id: string }, void];
  /** Unfinished edits. An id of null is a new rubric. */
  'rubrics:getEdit': [{ id: string | null }, KeptRubricEdit | null];
  'rubrics:keepEdit': [{ id: string | null; edit: RubricEdit }, void];
  'rubrics:dropEdit': [{ id: string | null }, void];
  'assignments:list': [void, AssignmentSummary[]];
  'assignments:create': [{ title: string; day: string; rubricId: string; classIds: string[] }, { id: string }];
  'assignments:update': [{ id: string; title: string; day: string; classIds: string[] }, void];
  'assignments:delete': [{ id: string }, void];
  'scores:get': [{ assignmentId: string; classId: string }, ScoreSheet];
  'scores:setLevel': [{ assignmentId: string; studentId: string; criterionId: string; levelId: string | null }, void];
  'scores:setStatus': [{ assignmentId: string; studentId: string; status: 'open' | 'missing' | 'excused' }, void];
  'scores:setLate': [{ assignmentId: string; studentId: string; late: boolean }, void];
  'scores:saveComment': [
    { id: string | null; assignmentId: string; studentId: string; criterionId: string | null; commentId: string | null; text: string },
    { id: string },
  ];
  'scores:deleteComment': [{ id: string }, void];
  'scores:setFinal': [{ assignmentId: string; classId: string; final: boolean }, void];
  'scores:cameUp': [{ assignmentId: string; classId: string }, { topic: string; students: StudentRef[] }[]];
  'scores:printSlips': [{ assignmentId: string; classId: string; to: 'printer' | 'file' }, { savedAs: string | null }];
  'scores:exportCsv': [{ assignmentId: string; classId: string }, { savedAs: string | null }];
  'comments:list': [void, BankComment[]];
  'comments:save': [{ id: string | null; kind: CommentKind; topic: string; text: string; unit: string }, { id: string }];
  'comments:delete': [{ id: string }, void];
  /** A starter comment that suits her as it is. */
  'comments:accept': [{ id: string }, void];
  'comments:fromUse': [{ useId: string; kind: CommentKind; topic: string }, { id: string }];
}

export const GRADING_CHANNELS: Record<keyof GradingInvoke, true> = {
  'rubrics:list': true,
  'rubrics:get': true,
  'rubrics:save': true,
  'rubrics:delete': true,
  'rubrics:accept': true,
  'rubrics:getEdit': true,
  'rubrics:keepEdit': true,
  'rubrics:dropEdit': true,
  'assignments:list': true,
  'assignments:create': true,
  'assignments:update': true,
  'assignments:delete': true,
  'scores:get': true,
  'scores:setLevel': true,
  'scores:setStatus': true,
  'scores:setLate': true,
  'scores:saveComment': true,
  'scores:deleteComment': true,
  'scores:setFinal': true,
  'scores:cameUp': true,
  'scores:printSlips': true,
  'scores:exportCsv': true,
  'comments:list': true,
  'comments:save': true,
  'comments:delete': true,
  'comments:accept': true,
  'comments:fromUse': true,
};
