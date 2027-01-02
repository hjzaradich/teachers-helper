import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { HandoffInvoke } from '../../../../../shared/contract/handoff';
import { invoke, messageOf } from '../../../api';
import { ErrorText } from '../../../components/ErrorText';
import { useAction } from '../../../hooks/useAction';

type Preview = HandoffInvoke['handoff:preview'][1][number];

/** A click this soon after the page has changed was meant for the page before. */
const TOO_SOON_MS = 1000;

/** As many as go at once. */
const MOST = 50;

interface Page {
  jobs: Preview[];
  /** How many more are in the outbox than can go at once. */
  more: number;
  folderOk: boolean;
}

/** One request, or else everything in the outbox. */
async function readPage(jobId: string | null): Promise<Page> {
  if (jobId !== null) {
    return { jobs: await invoke('handoff:preview', { jobIds: [jobId] }), more: 0, folderOk: true };
  }
  const { outbox, folderOk } = await invoke('handoff:get', undefined);
  const jobIds = outbox.slice(0, MOST).map(({ id }) => id);
  const jobs = jobIds.length > 0 ? await invoke('handoff:preview', { jobIds }) : [];
  return { jobs, more: outbox.length - jobs.length, folderOk };
}

const sameJobs = (a: Page, b: Page): boolean => JSON.stringify(a.jobs) === JSON.stringify(b.jobs);

/** All that Claude gets, and for the whole outbox the button that sends it, at the end. */
export function SendPanel({ jobId }: { jobId: string | null }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Read once, and not again behind her back: what is sent is what she has had in front of her.
  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [sending, setSending] = useState(false);
  const changedAt = useRef(-Infinity);
  const isOpen = useRef(false);
  const { error, run } = useAction();
  const navigate = useNavigate();

  useEffect(() => {
    let left = false;
    isOpen.current = true;
    heading.current?.focus();
    readPage(jobId).then(
      (read) => left || setPage(read),
      (thrown) => left || setFailed(messageOf(thrown)),
    );
    return () => {
      left = true;
      isOpen.current = false;
    };
  }, [jobId]);

  const send = (seen: Page) => {
    if (performance.now() - changedAt.current < TOO_SOON_MS) return;
    return run(async () => {
      setChanged(false);
      const now = await readPage(null);
      setPage(now);
      if (!sameJobs(now, seen)) {
        setChanged(true);
        changedAt.current = performance.now();
        heading.current?.focus();
        return;
      }
      if (!now.folderOk) return 'Nothing was sent, because your hand-off folder cannot be found.';
      setSending(true);
      try {
        await invoke('handoff:send', { jobIds: seen.jobs.map((job) => job.jobId) });
      } finally {
        setSending(false);
      }
      // She may have gone somewhere else in the meantime.
      if (isOpen.current) void navigate('/claude-drafts');
    });
  };

  return (
    <main className="screen ask-page">
      <p className="back">
        <Link to="/claude-drafts">Back to Claude drafts</Link>
      </p>
      <h1 tabIndex={-1} ref={heading}>
        What Claude gets
      </h1>
      <ErrorText text={failed} />
      <ErrorText
        text={changed ? 'Your requests have changed since you opened this page, so nothing was sent. Here they are as they are now.' : null}
      />
      {page && page.jobs.length === 0 && <p className="help">There is nothing in the outbox to send.</p>}
      {page && page.jobs.length > 0 && (
        <>
          <p className="help">
            {jobId === null
              ? 'This is everything that goes to Claude. Read it, and send it at the end of this page.'
              : 'This is everything that goes to Claude with this request.'}
          </p>
          <p className="help">
            What Anthropic, the company behind Claude, may do with it depends on your account. In Claude, look under Settings,
            then Privacy, for “Help Improve our AI models”.
          </p>
          {!page.folderOk && <FolderGone />}
          {page.jobs.map((job) => (
            <Told key={job.jobId} job={job} />
          ))}
          {jobId === null && (
            <div className="ask-end">
              {page.more > 0 && (
                <p>
                  Up to {MOST} requests go at a time. The other {page.more} stay in the outbox.
                </p>
              )}
              <ErrorText text={error} />
              <div className="actions">
                <p role="status">{sending && 'Sending…'}</p>
                <button type="button" className="primary" onClick={(event) => event.detail < 2 && void send(page)}>
                  Send
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}

function FolderGone() {
  return (
    <div className="ask-notice">
      <p>
        Your hand-off folder cannot be found, so nothing can be sent now. If it is on a drive, plug the drive in. If you moved
        or renamed the folder, choose it again in Settings.
      </p>
      <Link to="/settings">Open Settings</Link>
    </div>
  );
}

/** Everything that goes with one request. */
function Told({ job: { jobId, title, told, files, instructions } }: { job: Preview }) {
  const id = useId();
  const { error, run } = useAction();
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <dl className="ask-told">
        {told.map(({ label, text }, i) => (
          <div key={i}>
            <dt>{label}</dt>
            <dd>{text}</dd>
          </div>
        ))}
        {files.length > 0 && (
          <div>
            <dt>Files that go along</dt>
            {files.map((name, i) => (
              <dd key={name} className="ask-file">
                <span id={`${id}-${i}`}>{name}</span>
                <button
                  type="button"
                  aria-describedby={`${id}-${i}`}
                  onClick={() => void run(() => invoke('handoff:openFile', { jobId, name }))}
                >
                  Open
                </button>
              </dd>
            ))}
          </div>
        )}
      </dl>
      <ErrorText text={error} />
      <details>
        <summary>Show the instructions too</summary>
        <p className="help">The app writes these. They are the same for every request of this kind, but for what follows from your form.</p>
        <p className="ask-instructions">{instructions}</p>
      </details>
    </section>
  );
}
