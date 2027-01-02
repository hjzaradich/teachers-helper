// What the screens of the Claude hand-off can ask for. Every channel needs the vault unlocked.
// The input types come from the main process as types only, so nothing of it reaches a window.
import type { JobTypeName } from '../../main/handoff/job-types';
import type { LabDraftInput } from '../../main/handoff/lab-draft';
import type { LessonOutlineInput } from '../../main/handoff/lesson-outline';
import type { QuestionSetInput } from '../../main/handoff/question-set';
import type { RubricDraftInput } from '../../main/handoff/rubric-draft';

export type { JobTypeName };

/** What a form sends. The main process turns it into the input of the job. */
export type Ask =
  | { type: 'lab-draft'; unitId: string | null; input: LabDraftInput }
  | { type: 'lesson-outline'; unitId: string | null; input: Omit<LessonOutlineInput, 'materials'>; materialIds: string[] }
  | { type: 'question-set'; unitId: string | null; input: QuestionSetInput }
  | {
      type: 'slide-deck';
      unitId: string | null;
      outlineId: string;
      /** Counted from 1, or null for all of them. */
      day: number | null;
      maxSlides: number | null;
      notes: string;
    }
  | {
      type: 'rubric-draft';
      unitId: string | null;
      input: RubricDraftInput;
      /** The file with the directions, if they are not typed. */
      materialId: string | null;
      /** The file goes along as it is, and not only its text. */
      sendFile: boolean;
    };

/** One thing she asked for that has no answer yet. */
export interface JobInfo {
  id: string;
  type: JobTypeName;
  title: string;
  unitName: string | null;
  createdAt: string;
  /** Null while it is in the outbox. */
  sentAt: string | null;
  state: 'outbox' | 'sent' | 'failed';
  /** Why it failed, or why it could not be sent. Empty if there is nothing to say. */
  reason: string;
}

/** What went to Claude together and is not all back. */
export interface BatchInfo {
  id: string;
  sentAt: string;
  /** Those still waiting for an answer. */
  jobs: JobInfo[];
  /** An answer has come, but not to all of them. */
  partlyAnswered: boolean;
}

export interface HandoffView {
  outbox: JobInfo[];
  sent: BatchInfo[];
  failed: JobInfo[];
  /** False while the hand-off folder cannot be found. */
  folderOk: boolean;
  /** What is wrong with the folder or a result in it, in a sentence for her. */
  problem: string | null;
}

export interface DraftInfo {
  id: string;
  type: JobTypeName;
  title: string;
  unitName: string | null;
  receivedAt: string;
  state: 'waiting' | 'approved' | 'discarded';
}

export interface Draft extends Omit<DraftInfo, 'state'> {
  /** One that was replaced is on no list, and can only be read. */
  state: DraftInfo['state'] | 'replaced';
  /** The newest draft of the same job, once this one is replaced. */
  newerId: string | null;
  unitId: string | null;
  /** With her edits, so it may not fit the schema of its type. */
  content: unknown;
  /** What was sent to Claude with the job: the `input` of its type. */
  input: unknown;
  /** The places of what she has unticked, such as `hooks.2`. */
  leftOut: string[];
  /** Claude's note to her. */
  note: string;
  /** What deserves a second look, in sentences. */
  lookAt: string[];
  edited: boolean;
  /** The lab, rubric, outline or question set it became, or the path of the slide file in the library. */
  becameId: string | null;
}

/** `message` says what there is to say, such as that she has this answer already. */
export type ImportAnswer = { added: number; message: string | null };

export interface HandoffInvoke {
  'handoff:get': [void, HandoffView];
  /** With a job id, it changes one that is still in the outbox. */
  'handoff:ask': [{ jobId: string | null; ask: Ask }, { jobId: string }];
  /** `files` are those that the text was taken from, in her order, as they were then. `complete` is false for one that was cut. */
  'handoff:getAsk': [{ jobId: string }, { ask: Ask; files: { materialId: string; name: string; complete: boolean }[] }];
  'handoff:askAgain': [{ jobId: string }, { jobId: string }];
  'handoff:removeJob': [{ jobId: string }, void];
  /** Everything that goes to Claude with these jobs. */
  'handoff:preview': [
    { jobIds: string[] },
    { jobId: string; title: string; told: { label: string; text: string }[]; files: string[]; instructions: string }[],
  ];
  'handoff:openFile': [{ jobId: string; name: string }, void];
  /** Topics of wrong ideas in the comment bank, each once: first those of the unit, then the others, each part sorted. */
  'handoff:topicLabels': [{ unitId: string | null }, string[]];
  'handoff:send': [{ jobIds: string[] }, void];
  'handoff:showFolder': [void, void];
  'handoff:showRequest': [{ batchId: string }, void];
  /** Opens a file window itself. */
  'handoff:importFile': [void, ImportAnswer];
  'handoff:importText': [{ text: string }, ImportAnswer];
  /** The newest first. */
  'drafts:list': [void, DraftInfo[]];
  'drafts:get': [{ id: string }, Draft];
  'drafts:save': [{ id: string; content: unknown; leftOut: string[] }, { lookAt: string[] }];
  'drafts:setUnit': [{ id: string; unitId: string | null }, void];
  'drafts:approve': [{ id: string }, { becameId: string }];
  'drafts:discard': [{ id: string }, void];
  'drafts:bringBack': [{ id: string }, void];
}

export const HANDOFF_CHANNELS: Record<keyof HandoffInvoke, true> = {
  'handoff:get': true,
  'handoff:ask': true,
  'handoff:getAsk': true,
  'handoff:askAgain': true,
  'handoff:removeJob': true,
  'handoff:preview': true,
  'handoff:openFile': true,
  'handoff:topicLabels': true,
  'handoff:send': true,
  'handoff:showFolder': true,
  'handoff:showRequest': true,
  'handoff:importFile': true,
  'handoff:importText': true,
  'drafts:list': true,
  'drafts:get': true,
  'drafts:save': true,
  'drafts:setUnit': true,
  'drafts:approve': true,
  'drafts:discard': true,
  'drafts:bringBack': true,
};
