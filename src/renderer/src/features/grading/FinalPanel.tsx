// Marking one class as final, and taking that back.
import { useEffect, useRef, useState } from 'react';
import type { ScoreEntry } from '../../../../shared/contract/grading';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { FinalOutput } from './FinalOutput';
import type { Failure, SheetStore } from './sheet-store';

const REOPEN = 'Reopening takes these scores out of slips, exports and conference sheets until it is final again.';

interface Props {
  assignmentId: string;
  classId: string;
  /** In the order they are shown. */
  entries: ScoreEntry[];
  final: boolean;
  store: SheetStore;
  /** A name, or while names are hidden a code. */
  who(studentId: string): string;
  onGo(studentId: string): void;
}

export function FinalPanel({ assignmentId, classId, entries, final, store, who, onGo }: Props) {
  // Why the last try did not work, until the next one.
  const [failure, setFailure] = useState<Failure | null>(null);
  const [asking, setAsking] = useState(false);
  const [listed, setListed] = useState(false);
  const open = entries.filter((e) => e.status === 'open');
  const markButton = useRef<HTMLButtonElement>(null);
  const reopenButton = useRef<HTMLButtonElement>(null);
  const state = useRef<HTMLParagraphElement>(null);
  // Where the focus goes once the button that had it is gone.
  const focusNext = useRef(false);

  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    (final ? state.current : markButton.current)?.focus();
  }, [final]);

  const mark = async () => {
    setFailure(null);
    focusNext.current = true;
    const of = await store.markFinal();
    if (!of) return;
    focusNext.current = false;
    setFailure(of);
    setListed(true);
  };

  const reopen = async () => {
    setAsking(false);
    setFailure(null);
    focusNext.current = true;
    const of = await store.reopen();
    if (!of) return;
    focusNext.current = false;
    setFailure(of);
    reopenButton.current?.focus();
  };

  const waiting = open.length === 1 ? '1 student is still to score' : `${open.length} students are still to score`;

  return (
    <section className="grade-final" aria-label="Final">
      {final ? (
        <div className="grade-final-line">
          <p ref={state} tabIndex={-1}>
            <strong>✓ Final.</strong> Scores and comments for this class cannot be changed.
            {open.length > 0 && ` Not scored: ${open.length}. No slip for them, and the scores file says not scored.`}
          </p>
          <button type="button" ref={reopenButton} onClick={() => setAsking(true)}>
            Reopen
          </button>
        </div>
      ) : (
        <div className="grade-final-line">
          <button type="button" ref={markButton} onClick={() => void mark()}>
            Mark as final
          </button>
          {open.length > 0 && (
            <details open={listed} onToggle={(event) => setListed(event.currentTarget.open)}>
              <summary>{waiting}</summary>
              <ul>
                {open.map(({ student }) => (
                  <li key={student.id}>
                    <button type="button" onClick={() => onGo(student.id)}>
                      {who(student.id)}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      <FinalOutput assignmentId={assignmentId} classId={classId} final={final} />
      {asking && (
        <Question
          text={REOPEN}
          yes="Reopen"
          no="Keep it final"
          onYes={() => void reopen()}
          onNo={() => {
            setAsking(false);
            reopenButton.current?.focus();
          }}
        />
      )}
      <ErrorText text={failure ? failure.say(who(failure.studentId)) : null} />
    </section>
  );
}
