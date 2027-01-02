// The state of one score sheet and every write to it, for each way of scoring. No React here, so that it can be
// tested by itself: useSheet is what a screen calls.
import type { CommentUse, ScoreSheet } from '../../../../shared/contract/grading';
import { applyChange, type ScoreChange } from '../../../../shared/grading/sheet';
import type { IpcInvoke } from '../../../../shared/ipc-contract';
import { autoSaver } from '../../hooks/auto-save';

export type Invoke = <K extends keyof IpcInvoke>(channel: K, payload: IpcInvoke[K][0]) => Promise<IpcInvoke[K][1]>;

/** A comment of one student as the screen shows it. */
export interface CommentField extends Omit<CommentUse, 'id'> {
  /** Stays the same from the first letter on, while `id` is null until the comment is stored. */
  key: string;
  id: string | null;
  studentId: string;
  /** Why the newest words are not saved. */
  error: string | null;
}

export interface SheetView {
  sheet: ScoreSheet | undefined;
  comments: CommentField[];
  loadError: string | null;
  /** A change that could not be saved, and has been put back. */
  failed: string | null;
}

interface Held extends CommentField {
  typed: boolean;
  hidden: boolean;
  deleted: boolean;
  /** How many writes are on their way. */
  busy: number;
  /** One write after the other, so that each knows the id that the one before it was given. */
  chain: Promise<unknown>;
  saver: ReturnType<typeof autoSaver>;
}

const messageOf = (thrown: unknown) => (thrown instanceof Error ? thrown.message : String(thrown));
const ignore = () => {};

export class SheetStore {
  private server: ScoreSheet | undefined;
  /** Changes that are shown and not yet known to be stored, oldest first. */
  private pending: ScoreChange[] = [];
  private fields: Held[] = [];
  private loadError: string | null = null;
  private failed: string | null = null;
  private asked = 0;
  private answered = 0;
  private added = 0;
  private closed = false;
  private listeners = new Set<() => void>();
  private shown: SheetView = { sheet: undefined, comments: [], loadError: null, failed: null };

  constructor(
    private readonly assignmentId: string,
    private readonly classId: string,
    private readonly invoke: Invoke,
    /** Is told what was lost when there is no screen left to say it. */
    private readonly lost: (message: string) => void,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  view = (): SheetView => this.shown;

  open(): void {
    this.closed = false;
    for (const field of this.fields) field.saver.enter('');
    this.refresh();
  }

  /** What is typed and not saved is sent. */
  close(): void {
    this.closed = true;
    for (const field of this.fields) field.saver.leave();
  }

  flush = (): void => {
    for (const field of this.fields) field.saver.flush();
  };

  refresh = (): void => {
    const turn = ++this.asked;
    const isNews = () => {
      if (this.closed || turn < this.answered) return false;
      this.answered = turn;
      return true;
    };
    this.invoke('scores:get', { assignmentId: this.assignmentId, classId: this.classId }).then(
      (sheet) => {
        if (!isNews()) return;
        this.server = sheet;
        this.loadError = null;
        this.adopt(sheet);
        this.emit();
      },
      (thrown) => {
        if (!isNews()) return;
        this.loadError = messageOf(thrown);
        this.emit();
      },
    );
  };

  /** Shows a change at once, and takes it back if it cannot be stored. */
  change(change: ScoreChange): void {
    const of = { assignmentId: this.assignmentId, studentId: change.studentId };
    this.pending.push(change);
    this.failed = null;
    this.emit();
    const stored =
      change.kind === 'level'
        ? this.invoke('scores:setLevel', { ...of, criterionId: change.criterionId, levelId: change.levelId })
        : change.kind === 'status'
          ? this.invoke('scores:setStatus', { ...of, status: change.status })
          : this.invoke('scores:setLate', { ...of, late: change.late });
    const settle = () => (this.pending = this.pending.filter((one) => one !== change));
    stored.then(
      () => {
        // The answers come in the order asked, so every later reading of the sheet has this in it.
        if (this.server) this.server = applyChange(this.server, change);
        settle();
        this.emit();
      },
      (thrown) => {
        settle();
        this.report(`The change for ${this.nameOf(change.studentId)} was not saved. ${messageOf(thrown)}`);
      },
    );
  }

  /**
   * Starts a comment and returns its key. One of her own is stored when she types; one from the bank at once.
   */
  addComment(studentId: string, criterionId: string | null, from?: { commentId: string; text: string }): string {
    const blank =
      !from &&
      this.fields.find(
        (f) => f.studentId === studentId && f.criterionId === criterionId && !f.deleted && !f.id && !f.text && !f.busy,
      );
    const field =
      blank ||
      this.hold({
        id: null,
        studentId,
        criterionId,
        commentId: from?.commentId ?? null,
        kind: null,
        topic: null,
        text: '',
      });
    field.hidden = false;
    if (from) {
      this.type(field.key, from.text);
      field.saver.flush();
    }
    this.emit();
    return field.key;
  }

  type(key: string, text: string): void {
    const field = this.field(key);
    if (!field) return;
    field.text = text;
    field.typed = true;
    field.hidden = false;
    field.saver.change(text, (words) => this.save(field, words));
    this.emit();
  }

  /** She has left the field. An empty comment is no longer shown. */
  leaveComment(key: string): void {
    const field = this.field(key);
    if (!field) return;
    field.saver.flush();
    if (field.text.trim()) return;
    field.hidden = true;
    this.emit();
  }

  deleteComment(key: string): void {
    const field = this.field(key);
    if (!field) return;
    field.deleted = true;
    this.failed = null;
    this.emit();
    this.inOrder(field, async () => {
      if (field.id === null) return;
      try {
        await this.invoke('scores:deleteComment', { id: field.id });
      } catch (thrown) {
        field.deleted = false;
        this.report(`The comment for ${this.nameOf(field.studentId)} was not deleted. ${messageOf(thrown)}`);
      }
    });
  }

  /** Sends at once if nothing of this comment is on its way, and otherwise after that. */
  private inOrder(field: Held, write: () => Promise<void>): Promise<void> {
    const written = field.busy === 0 ? write() : field.chain.catch(ignore).then(write);
    field.busy += 1;
    const done = written.finally(() => (field.busy -= 1));
    field.chain = done;
    // Whoever cares about a failure listens to what is returned.
    done.catch(ignore);
    return done;
  }

  private save(field: Held, text: string): Promise<unknown> {
    if (field.deleted) return Promise.resolve();
    return this.inOrder(field, async () => {
      const empty = !text.trim();
      if (empty && field.id === null) return;
      const { id } = await this.invoke('scores:saveComment', {
        id: field.id,
        assignmentId: this.assignmentId,
        studentId: field.studentId,
        criterionId: field.criterionId,
        commentId: field.commentId,
        text,
      });
      // An emptied comment is deleted, so words typed after that start another.
      field.id = empty ? null : id;
    });
  }

  private hold(comment: Omit<CommentField, 'key' | 'error'>): Held {
    const field: Held = {
      ...comment,
      key: `comment-${++this.added}`,
      error: null,
      typed: false,
      hidden: false,
      deleted: false,
      busy: 0,
      chain: Promise.resolve(),
      saver: autoSaver(
        (message) => {
          field.error = message;
          this.emit();
        },
        (message) => this.lost(`A comment for ${this.nameOf(field.studentId)} was not saved. ${message}`),
      ),
    };
    this.fields.push(field);
    return field;
  }

  /** Takes in the stored comments that are not held yet. */
  private adopt(sheet: ScoreSheet): void {
    for (const { student, comments } of sheet.entries) {
      // While one is being written, a comment without an id here may be a stored one.
      const writing = this.fields.some((f) => f.studentId === student.id && f.busy > 0);
      for (const use of comments) {
        const field = this.fields.find((f) => f.id === use.id);
        if (field) {
          const { text, ...rest } = use;
          Object.assign(field, rest, field.typed ? {} : { text });
        } else if (!writing) this.hold({ ...use, studentId: student.id });
      }
    }
  }

  private field = (key: string) => this.fields.find((field) => field.key === key);

  private nameOf = (studentId: string) =>
    this.server?.entries.find(({ student }) => student.id === studentId)?.student.name ?? 'a student';

  private report(message: string): void {
    if (this.closed) return this.lost(message);
    this.failed = message;
    this.emit();
  }

  private emit(): void {
    this.shown = {
      sheet: this.server && this.pending.reduce(applyChange, this.server),
      comments: this.fields
        .filter((field) => !field.hidden && !field.deleted)
        .map(({ key, id, studentId, criterionId, commentId, kind, topic, text, error }) => ({
          key, id, studentId, criterionId, commentId, kind, topic, text, error,
        })),
      loadError: this.loadError,
      failed: this.failed,
    };
    for (const listener of this.listeners) listener();
  }
}
