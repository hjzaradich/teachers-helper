// Classes, students, notes and family contacts. Every channel needs the vault unlocked.
import type { TypedName } from '../people/names';
import type { RosterForm } from '../people/roster';
import type { ContactMethod, NoteSource, ScoreStatus, StudentRef, Tag, Tone } from '../people/types';
import type { Sample } from './samples';

export interface ClassInfo {
  id: string;
  name: string;
  practice: boolean;
  seatRows: number;
  seatCols: number;
  students: number;
}

/** With an id, a student who is there already is enrolled, and no new one is made. */
export interface RosterEntry extends TypedName {
  studentId?: string;
}

export interface RosterStudent extends StudentRef {
  sortName: string;
  seat: { row: number; col: number } | null;
  lastNoteDay: string | null;
}

export interface Student extends StudentRef {
  sortName: string;
  pronunciation: string;
  classes: { id: string; name: string }[];
}

export interface Note {
  id: string;
  studentId: string;
  tag: Tag | null;
  text: string;
  source: NoteSource;
  day: string;
  at: string;
}

export interface Contact {
  id: string;
  studentId: string;
  method: ContactMethod | null;
  topic: string;
  outcome: string;
  day: string;
  at: string;
}

export type TimelineEntry =
  | { kind: 'note'; note: Note }
  | { kind: 'contact'; contact: Contact }
  | { kind: 'sample'; sample: Sample }
  | {
      kind: 'score';
      assignmentId: string;
      /** Null once the class it was given to is deleted. */
      classId: string | null;
      title: string;
      day: string;
      status: ScoreStatus;
      late: boolean;
      percent: number | null;
      final: boolean;
      comments: { criterion: string | null; text: string }[];
    };

export interface NoteFilter {
  text: string;
  tagId: string | null;
  classId: string | null;
  from: string | null;
  to: string | null;
}

/** A form whose fields are kept as she types them, so that a lock does not cost her the work. */
export type DraftForm = 'contact' | 'task' | 'tag';

export interface PeopleInvoke {
  'classes:list': [void, ClassInfo[]];
  /** `former` are the students who left this class and can be added back. */
  'classes:get': [{ id: string }, { info: ClassInfo; students: RosterStudent[]; former: StudentRef[] }];
  'classes:create': [{ name: string; students: RosterEntry[]; schoolOk: boolean }, { id: string }];
  'classes:schoolOk': [void, boolean];
  /** What she typed and has not saved, for the new class (`classId` null) or the students to add to one. */
  'classes:getDraft': [{ classId: string | null }, { name: string; form: RosterForm } | null];
  /** A `draft` of null drops it. */
  'classes:setDraft': [{ classId: string | null; draft: { name: string; form: RosterForm } | null }, void];
  'classes:rename': [{ id: string; name: string }, void];
  'classes:delete': [{ id: string }, void];
  'classes:addStudents': [{ id: string; students: RosterEntry[] }, void];
  'classes:removeStudent': [{ id: string; studentId: string }, void];
  'classes:setGrid': [{ id: string; rows: number; cols: number }, void];
  'classes:setSeat': [{ id: string; studentId: string; seat: { row: number; col: number } | null }, void];
  'classes:printCodes': [{ id: string; to: 'printer' | 'file' }, { savedAs: string | null }];
  'practice:status': [void, { loaded: boolean }];
  'practice:load': [void, void];
  'practice:remove': [void, void];
  'students:list': [void, (StudentRef & { classNames: string[] })[]];
  'students:get': [{ id: string }, Student];
  'students:update': [{ id: string; name: string; sortName: string; preferredName: string; pronunciation: string }, void];
  'students:delete': [{ id: string }, void];
  'students:timeline': [{ id: string }, TimelineEntry[]];
  'students:deleteAll': [{ passcode: string; backupsToo: boolean }, { ok: boolean }];
  /**
   * What a deletion of all student data that has not finished still owes: 'backups' if old backups may
   * hold it, 'copies' if only older files here may. Null if nothing, or while one is running.
   */
  'students:deletionLeft': [void, { left: 'backups' | 'copies' | null }];
  /** Removes only what such a deletion left behind, and never a row. */
  'students:finishDeletion': [{ passcode: string }, { ok: boolean }];
  /** Takes the note of it away, and removes nothing. */
  'students:leaveDeletion': [void, void];
  'tags:list': [void, Tag[]];
  'tags:save': [{ id: string | null; name: string; tone: Tone }, { id: string }];
  'tags:delete': [{ id: string }, void];
  'notes:add': [{ studentId: string; tagId: string | null; text: string; source: NoteSource }, Note];
  'notes:update': [{ id: string; tagId: string | null; text: string }, void];
  'notes:delete': [{ id: string }, void];
  /** Within five seconds of deleting, and not after a lock. */
  'notes:undoDelete': [{ id: string }, void];
  'notes:getDraft': [{ studentId: string }, { text: string; tagId: string | null } | null];
  'notes:setDraft': [{ studentId: string; text: string; tagId: string | null }, void];
  'notes:search': [NoteFilter, { notes: (Note & { studentName: string })[]; more: boolean }];
  'notes:unnoticed': [{ classId: string }, { days: number; students: { student: StudentRef; lastNoteDay: string | null }[] }];
  'notes:setUnnoticedDays': [{ days: number }, void];
  'contacts:save': [
    { id: string | null; studentId: string; method: ContactMethod | null; topic: string; outcome: string; day: string },
    { id: string },
  ];
  'contacts:delete': [{ id: string }, void];
  /** As for a note. */
  'contacts:undoDelete': [{ id: string }, void];
  /** `studentId` is null for a form that names no student. */
  'people:getDraft': [{ form: DraftForm; studentId: string | null }, Record<string, string> | null];
  /** `fields` of null drops it. */
  'people:setDraft': [{ form: DraftForm; studentId: string | null; fields: Record<string, string> | null }, void];
}

export const PEOPLE_CHANNELS: Record<keyof PeopleInvoke, true> = {
  'classes:list': true,
  'classes:get': true,
  'classes:create': true,
  'classes:schoolOk': true,
  'classes:getDraft': true,
  'classes:setDraft': true,
  'classes:rename': true,
  'classes:delete': true,
  'classes:addStudents': true,
  'classes:removeStudent': true,
  'classes:setGrid': true,
  'classes:setSeat': true,
  'classes:printCodes': true,
  'practice:status': true,
  'practice:load': true,
  'practice:remove': true,
  'students:list': true,
  'students:get': true,
  'students:update': true,
  'students:delete': true,
  'students:timeline': true,
  'students:deleteAll': true,
  'students:deletionLeft': true,
  'students:finishDeletion': true,
  'students:leaveDeletion': true,
  'tags:list': true,
  'tags:save': true,
  'tags:delete': true,
  'notes:add': true,
  'notes:update': true,
  'notes:delete': true,
  'notes:undoDelete': true,
  'notes:getDraft': true,
  'notes:setDraft': true,
  'notes:search': true,
  'notes:unnoticed': true,
  'notes:setUnnoticedDays': true,
  'contacts:save': true,
  'contacts:delete': true,
  'contacts:undoDelete': true,
  'people:getDraft': true,
  'people:setDraft': true,
};
