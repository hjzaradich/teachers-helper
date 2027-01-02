import { useCallback, useEffect, useId, useState } from 'react';
import type { Note } from '../../../../shared/contract/people';
import { UNDO_MS } from '../../../../shared/people/undo';
import { invoke } from '../../api';
import type { useAction } from '../../hooks/useAction';
import './style.css';

/** What can be taken back for a few seconds. */
interface Undoable {
  /** Counts up, so that the next one is told from this one even if it says the same. */
  turn: number;
  done: string;
  /** Of a deletion, whose Undo takes the focus from what has just gone. */
  deletion: boolean;
  undo(): Promise<void>;
}

/**
 * Undo for what was just saved or deleted, the same wherever a note is written. `lines` goes on the page,
 * and `run` is the caller's, which shows what goes wrong.
 */
export function useUndo(run: ReturnType<typeof useAction>['run']) {
  const [undoables, setUndoables] = useState<Undoable[]>([]);
  // Counts up, so that the note form is made anew with a note that was put back into it.
  const [formKey, setFormKey] = useState(0);
  const gone = useCallback((turn: number) => setUndoables((last) => last.filter((each) => each.turn !== turn)), []);
  const offer = (next: Omit<Undoable, 'turn'>) =>
    setUndoables((last) => [...last, { turn: (last.at(-1)?.turn ?? 0) + 1, ...next }]);

  return {
    offer,
    /** For a note just saved. Its Undo puts the words back into the form, which `reopen` then shows. */
    offerNote: (note: Note, reopen: () => void) =>
      offer({
        done: 'Note saved.',
        deletion: false,
        undo: async () => {
          if (!(await takeBack(note))) return;
          setFormKey((times) => times + 1);
          reopen();
        },
      }),
    /** The key of the note form. */
    formKey,
    // The element stays, so that a screen reader announces what is put in it.
    lines: (
      <div role="status">
        {undoables.map((undoable) => (
          <UndoLine
            key={undoable.turn}
            undoable={undoable}
            onUndo={() =>
              void run(async () => {
                gone(undoable.turn);
                await undoable.undo();
              })
            }
            onGone={gone}
          />
        ))}
      </div>
    ),
  };
}

/** Puts a note just saved back into the form, before anything she has typed since. False if it is gone. */
async function takeBack({ id, studentId }: Note): Promise<boolean> {
  // As it says now: she may have changed it. If she has deleted it, there is nothing to take back.
  const entries = await invoke('students:timeline', { id: studentId });
  const note = entries.flatMap((each) => (each.kind === 'note' && each.note.id === id ? [each.note] : []))[0];
  if (!note) return false;
  const since = await invoke('notes:getDraft', { studentId });
  const text = since?.text ? `${note.text}\n${since.text}` : note.text;
  // The words are kept before the note goes, so that they are never nowhere.
  await invoke('notes:setDraft', { studentId, text, tagId: note.tag?.id ?? since?.tagId ?? null });
  await invoke('notes:delete', { id });
  return true;
}

interface UndoLineProps {
  undoable: Undoable;
  onUndo(): void;
  onGone(turn: number): void;
}

/** One thing that can be taken back, for a few seconds from when it appears. */
function UndoLine({ undoable: { turn, done, deletion }, onUndo, onGone }: UndoLineProps) {
  const textId = useId();
  useEffect(() => {
    const timer = setTimeout(() => onGone(turn), UNDO_MS);
    return () => clearTimeout(timer);
  }, [turn, onGone]);

  return (
    <p className="people-undo">
      <span id={textId}>{done}</span>{' '}
      <button type="button" autoFocus={deletion} aria-describedby={textId} onClick={onUndo}>
        Undo
      </button>
    </p>
  );
}
