import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { DraftInfo } from '../../../../../shared/contract/handoff';
import { ErrorText } from '../../../components/ErrorText';
import { useQuery } from '../../../hooks/useQuery';
import { Outbox } from '../ask/Outbox';
import { BringIn } from './BringIn';
import './inbox.css';
import { DraftRow, FailedRow, SentRow, type RowProps } from './Rows';
import { useNow } from './useNow';

/** 'handoff' is announced when what is wrong in the folder changes. */
const TABLES = ['handoff_batch', 'handoff_job', 'claude_draft', 'unit', 'handoff'];

export function Inbox() {
  const handoff = useQuery('handoff:get', undefined, TABLES);
  const drafts = useQuery('drafts:list', undefined, ['claude_draft', 'unit']);
  const now = useNow();
  const [done, setDone] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const focusTitle = () => heading.current?.focus();
  useEffect(focusTitle, []);

  /** The row goes or moves, and focus would go with it. */
  const tell = (text: string) => {
    setDone(text);
    focusTitle();
  };
  const row = { onDone: tell, onFocusLost: focusTitle };
  const { outbox = [], sent = [], failed = [], folderOk = true, problem = null } = handoff.data ?? {};
  const waiting = drafts.data?.filter(({ state }) => state === 'waiting') ?? [];
  const decided = drafts.data?.filter(({ state }) => state !== 'waiting') ?? [];
  const nothing =
    handoff.data && drafts.data && [outbox, sent, failed, drafts.data].every((list) => list.length === 0);

  return (
    <main className="screen handoff-inbox">
      <h1 tabIndex={-1} ref={heading}>
        Claude drafts
      </h1>
      <p className="help">Drafts from Claude come in here. You check each one before you use it.</p>
      <p role="status" className="handoff-done">
        {done}
      </p>
      <BringIn />
      <ErrorText text={handoff.error ?? drafts.error} />
      <div role="status">
        {!folderOk && (
          <p className="handoff-notice">
            The hand-off folder cannot be found, so nothing can go to Claude or come back through it. Check that its disk
            is connected, or choose another folder in <Link to="/settings">Settings</Link>.
          </p>
        )}
        {problem && <p className="handoff-notice">{problem}</p>}
      </div>
      <Outbox />
      {nothing && <p className="handoff-nothing">No drafts yet. Once you have asked Claude for something, it shows up here.</p>}
      {sent.length > 0 && (
        <List title="Waiting for Claude">
          {sent.flatMap(({ id, sentAt, partlyAnswered, jobs }) =>
            jobs.map((job) => <SentRow key={`${id} ${job.id}`} {...{ job, sentAt, partlyAnswered, now }} {...row} />),
          )}
        </List>
      )}
      {failed.length > 0 && (
        <List title="Claude could not do these">
          {failed.map((job) => (
            <FailedRow key={job.id} job={job} {...row} />
          ))}
        </List>
      )}
      {waiting.length > 0 && (
        <List title="Waiting for you">
          {waiting.map((draft) => (
            <DraftRow key={draft.id} draft={draft} now={now} {...row} />
          ))}
        </List>
      )}
      {decided.length > 0 && <Decided drafts={decided} now={now} {...row} />}
    </main>
  );
}

function List({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <ul className="handoff-rows">{children}</ul>
    </section>
  );
}

function Decided({ drafts, now, ...row }: RowProps & { drafts: DraftInfo[]; now: number }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="panel" aria-label="Approved and discarded">
      <h2>
        <button type="button" className="handoff-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span aria-hidden="true">{open ? '▾' : '▸'}</span> Approved and discarded
        </button>
      </h2>
      {open && (
        <ul className="handoff-rows">
          {drafts.map((draft) => (
            <DraftRow key={draft.id} draft={draft} now={now} {...row} />
          ))}
        </ul>
      )}
    </section>
  );
}
