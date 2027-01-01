import { useEffect, useId, useRef } from 'react';
import { Link, useParams } from 'react-router';
import type { Draft } from '../../../../../shared/contract/handoff';
import { invoke } from '../../../api';
import { ErrorText } from '../../../components/ErrorText';
import { focusHeading } from '../../../focus-heading';
import { useAction } from '../../../hooks/useAction';
import { useQuery } from '../../../hooks/useQuery';
import { DraftViews } from '../DraftViews';

export function DraftPage() {
  const { id = '' } = useParams();
  const draft = useQuery('drafts:get', { id }, ['claude_draft', 'unit']);
  return (
    <main className="screen">
      {draft.data && <DraftView key={id} draft={draft.data} />}
      {!draft.data && draft.error && (
        <h1 tabIndex={-1} ref={focusHeading}>
          Draft from Claude
        </h1>
      )}
      <ErrorText text={draft.error} />
    </main>
  );
}

function DraftView({ draft }: { draft: Draft }) {
  const { id, type, content, leftOut, note, lookAt, state } = draft;
  const { View, approveLabel } = DraftViews[type];
  const { error, run } = useAction();
  const heading = useRef<HTMLHeadingElement>(null);
  const noteId = useId();
  const lookAtId = useId();
  useEffect(() => heading.current?.focus(), []);

  const decide = (channel: 'drafts:approve' | 'drafts:discard') =>
    run(async () => {
      await invoke(channel, { id });
      // The buttons go, and focus would go with them.
      heading.current?.focus();
    });

  return (
    <>
      <h1 tabIndex={-1} ref={heading}>
        {draft.title}
      </h1>
      <p role="status" className="handoff-state">
        <StateOf draft={draft} />
      </p>
      {note && (
        <section className="panel" aria-labelledby={noteId}>
          <h2 id={noteId}>Claude&apos;s note</h2>
          <p className="handoff-written">{note}</p>
        </section>
      )}
      {lookAt.length > 0 && (
        <section className="panel" aria-labelledby={lookAtId}>
          <h2 id={lookAtId}>Look at these first</h2>
          <ul>
            {lookAt.map((sentence, i) => (
              <li key={i}>{sentence}</li>
            ))}
          </ul>
        </section>
      )}
      <View content={content} leftOut={leftOut} input={draft.input} unitId={draft.unitId} becameId={draft.becameId} onChange={null} />
      {state === 'waiting' && (
        <div className="actions">
          <button type="button" className="primary" onClick={() => void decide('drafts:approve')}>
            {approveLabel}
          </button>
          <button type="button" onClick={() => void decide('drafts:discard')}>
            Discard
          </button>
        </div>
      )}
      <ErrorText text={error} />
    </>
  );
}

function StateOf({ draft: { type, state, newerId, becameId } }: { draft: Draft }) {
  if (state === 'waiting') return 'Draft from Claude. Check it before you use it.';
  if (state === 'discarded') return 'You discarded this draft.';
  if (state === 'replaced') {
    return (
      <>
        Claude has sent a newer version of this draft.{' '}
        {newerId && <Link to={`/claude-drafts/${newerId}`}>Go to the newer version</Link>}
      </>
    );
  }
  return (
    <>
      You approved this draft.{' '}
      {type === 'lab-draft' && becameId && <Link to={`/teaching/labs/${becameId}`}>Go to the lab</Link>}
    </>
  );
}
