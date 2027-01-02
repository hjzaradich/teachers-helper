import { useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { JobInfo } from '../../../../../shared/contract/handoff';
import { invoke } from '../../../api';
import { ErrorText } from '../../../components/ErrorText';
import { Question } from '../../../components/Question';
import { useAction } from '../../../hooks/useAction';
import { useQuery } from '../../../hooks/useQuery';
import { KIND_WORDS } from '../words';
import { AskLinks } from './AskLinks';
import { FORM_KINDS } from './forms';
import { Steps } from './Steps';
import { useRefusals, type Refusal } from './useAskForm';
import './ask.css';

/** What she has asked for and not sent, and what to do in Claude once she has. */
export function Outbox() {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const { data, error } = useQuery('handoff:get', undefined, ['handoff', 'handoff_job', 'handoff_batch', 'unit']);
  const navigate = useNavigate();
  const refusals = useRefusals().filter(({ jobId }) => jobId === null || data?.outbox.some(({ id }) => id === jobId));
  return (
    <>
      {data && data.sent.length > 0 && <Steps sent={data.sent} />}
      <section className="panel" aria-labelledby={id}>
        <h2 id={id} tabIndex={-1} ref={heading} className="ask-heading">
          Not sent yet
        </h2>
        <ErrorText text={error} />
        {refusals.map((refusal) => (
          <Refused key={refusal.jobId ?? refusal.type} refusal={refusal} />
        ))}
        {data?.outbox.length === 0 && <p className="help">What you ask Claude for will wait here until you send it.</p>}
        {data && data.outbox.length > 0 && (
          <>
            <ul className="ask-outbox">
              {data.outbox.map((job) => (
                <Waiting key={job.id} job={job} onRemoved={() => heading.current?.focus()} />
              ))}
            </ul>
            <div className="ask-send">
              <button type="button" className="primary" onClick={() => void navigate('/claude-drafts/ask/send')}>
                Send to Claude…
              </button>
              <p className="help">You see everything that goes before it is sent.</p>
            </div>
          </>
        )}
        <AskLinks unitId={null} kinds={FORM_KINDS} />
      </section>
    </>
  );
}

/** The reason is at the form, where she can do something about it. */
function Refused({ refusal: { type, jobId } }: { refusal: Refusal }) {
  const id = useId();
  const kind = KIND_WORDS[type];
  return (
    <div className="ask-refused">
      <ErrorText
        id={id}
        text={jobId === null ? `Your request for ${kind} was not added.` : `The change to your request for ${kind} was not saved.`}
      />
      <Link to={`/claude-drafts/ask/${type}${jobId === null ? '' : `?${new URLSearchParams({ job: jobId })}`}`} aria-describedby={id}>
        Back to the form
      </Link>
    </div>
  );
}

function Waiting({ job, onRemoved }: { job: JobInfo; onRemoved(): void }) {
  const titleId = useId();
  const [asking, setAsking] = useState(false);
  const removeButton = useRef<HTMLButtonElement>(null);
  const { error, run } = useAction();
  const address = new URLSearchParams({ job: job.id });
  const remove = () =>
    run(async () => {
      await invoke('handoff:removeJob', { jobId: job.id });
      onRemoved();
    });
  const keep = () => {
    setAsking(false);
    removeButton.current?.focus();
  };
  return (
    <li>
      <h3 id={titleId}>{job.title}</h3>
      <p className="help">
        You ask for {KIND_WORDS[job.type]}
        {job.unitName !== null && `, in ${job.unitName}`}.
      </p>
      {job.reason && <p className="ask-reason">{job.reason}</p>}
      <div className="ask-do">
        <Link to={`/claude-drafts/ask/send?${address}`} aria-describedby={titleId}>
          See what Claude gets
        </Link>
        {FORM_KINDS.includes(job.type) && (
          <Link to={`/claude-drafts/ask/${job.type}?${address}`} aria-describedby={titleId}>
            Change
          </Link>
        )}
        <button type="button" ref={removeButton} aria-describedby={titleId} onClick={() => setAsking(true)}>
          Remove
        </button>
      </div>
      {asking && (
        <Question
          text="Remove this request? What you typed in it is gone then."
          yes="Remove it"
          no="Keep it"
          onYes={() => void remove()}
          onNo={keep}
        />
      )}
      <ErrorText text={error} />
    </li>
  );
}
