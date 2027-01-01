import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { DraftInfo, JobInfo } from '../../../../../shared/contract/handoff';
import { invoke } from '../../../api';
import { ErrorText } from '../../../components/ErrorText';
import { Question } from '../../../components/Question';
import { useAction } from '../../../hooks/useAction';
import { KIND_MINUTES, KIND_WORDS } from '../words';
import { oneClick } from './one-click';
import { agoText, isLate } from './waiting';

export interface RowProps {
  /** Says what an action did, once its row is gone. */
  onDone(text: string): void;
  /** The row had the focus, and goes. */
  onFocusLost(): void;
}

/** A row can go by itself, such as when an answer comes. */
function Row({ onFocusLost, children }: Pick<RowProps, 'onFocusLost'> & { children: ReactNode }) {
  const row = useRef<HTMLLIElement>(null);
  const tell = useRef(onFocusLost);
  useLayoutEffect(() => void (tell.current = onFocusLost));
  useLayoutEffect(() => {
    const item = row.current;
    // This runs just before the row is taken off the page.
    return () => {
      if (item?.contains(document.activeElement)) tell.current();
    };
  }, []);
  return <li ref={row}>{children}</li>;
}

/** "A lab, for Enzymes." */
function aboutText({ type, unitName }: Pick<JobInfo, 'type' | 'unitName'>): string {
  const kind = KIND_WORDS[type];
  return `${kind[0]!.toUpperCase()}${kind.slice(1)}${unitName ? `, for ${unitName}` : ''}.`;
}

/** A request that Claude has not answered. */
export function SentRow({ job, sentAt, partlyAnswered, now, onDone, onFocusLost }: RowProps & {
  job: JobInfo;
  sentAt: string;
  partlyAnswered: boolean;
  now: number;
}) {
  const titleId = useId();
  return (
    <Row onFocusLost={onFocusLost}>
      <h3 id={titleId}>{job.title}</h3>
      <p className="handoff-about">
        {aboutText(job)} Sent {agoText(sentAt, now)}. Claude takes about {KIND_MINUTES[job.type]} minutes for{' '}
        {KIND_WORDS[job.type]}.
      </p>
      {partlyAnswered && <p>Claude has answered others that you sent with this one, but not this one yet.</p>}
      {isLate(job.type, sentAt, now) && (
        <>
          <p>Still nothing? Look in the Claude app: it may have a question for you.</p>
          <GiveUp
            job={job}
            titleId={titleId}
            label="Stop waiting"
            question={`Stop waiting for “${job.title}”? What you asked for goes too, and you cannot get it back.`}
            yes="Stop waiting for it"
            no="Keep waiting"
            onGone={() => onDone(`The app no longer waits for “${job.title}”.`)}
          />
        </>
      )}
    </Row>
  );
}

/** A request that Claude could not do. */
export function FailedRow({ job, onDone, onFocusLost }: RowProps & { job: JobInfo }) {
  const titleId = useId();
  return (
    <Row onFocusLost={onFocusLost}>
      <h3 id={titleId}>{job.title}</h3>
      <p className="handoff-about">{aboutText(job)}</p>
      <p className="handoff-written">{job.reason}</p>
      <GiveUp
        job={job}
        titleId={titleId}
        label="Remove"
        question={`Remove “${job.title}”? What you asked for goes too, and you cannot get it back.`}
        yes="Remove request"
        no="Keep it"
        onGone={() => onDone(`“${job.title}” was removed.`)}
        onAskedAgain={() => onDone(`“${job.title}” is ready to send again. It is under “Not sent yet”.`)}
      />
    </Row>
  );
}

interface GiveUpProps {
  job: JobInfo;
  titleId: string;
  label: string;
  question: string;
  yes: string;
  no: string;
  onGone(): void;
  /** Offers to ask again, too. */
  onAskedAgain?(): void;
}

function GiveUp({ job: { id: jobId }, titleId, label, question, yes, no, onGone, onAskedAgain }: GiveUpProps) {
  const [asking, setAsking] = useState(false);
  const { error, run } = useAction();
  const button = useRef<HTMLButtonElement>(null);
  const keep = () => {
    setAsking(false);
    button.current?.focus();
  };
  return (
    <>
      <div className="handoff-buttons">
        {onAskedAgain && (
          <button
            type="button"
            aria-describedby={titleId}
            onClick={oneClick(() =>
              run(async () => {
                await invoke('handoff:askAgain', { jobId });
                onAskedAgain();
              }),
            )}
          >
            Ask again
          </button>
        )}
        <button type="button" ref={button} aria-describedby={titleId} onClick={() => setAsking(true)}>
          {label}
        </button>
      </div>
      {asking && (
        <Question
          text={question}
          yes={yes}
          no={no}
          onYes={() => {
            keep(); // where focus stays if it does not work
            void run(async () => {
              await invoke('handoff:removeJob', { jobId });
              onGone();
            });
          }}
          onNo={keep}
        />
      )}
      <ErrorText text={error} />
    </>
  );
}

export function DraftRow({ draft, now, onDone, onFocusLost }: RowProps & { draft: DraftInfo; now: number }) {
  const { id, title, state } = draft;
  const titleId = useId();
  const { error, run } = useAction();
  return (
    <Row onFocusLost={onFocusLost}>
      <h3 id={titleId}>
        <Link to={`/claude-drafts/${id}`}>{title}</Link>
      </h3>
      <p className="handoff-about">
        {aboutText(draft)} {END[state]} {state === 'waiting' && `Came ${agoText(draft.receivedAt, now)}.`}
      </p>
      {state === 'discarded' && (
        <div className="handoff-buttons">
          <button
            type="button"
            aria-describedby={titleId}
            onClick={oneClick(() =>
              run(async () => {
                await invoke('drafts:bringBack', { id });
                onDone(`“${title}” is waiting for you again.`);
              }),
            )}
          >
            Bring back
          </button>
        </div>
      )}
      <ErrorText text={error} />
    </Row>
  );
}

const END: Record<DraftInfo['state'], ReactNode> = { waiting: null, approved: 'Approved.', discarded: 'Discarded.' };
