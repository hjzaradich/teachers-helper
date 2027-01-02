import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import type { Ask, JobTypeName } from '../../../../../shared/contract/handoff';
import { ErrorText } from '../../../components/ErrorText';
import { focusHeading } from '../../../focus-heading';
import { useQuery } from '../../../hooks/useQuery';
import { KIND_WORDS } from '../words';
import { formFor } from './forms';
import { SendPanel } from './SendPanel';
import './ask.css';

/** A form to ask for a draft of one kind, or the page of what Claude gets. */
export function AskScreen() {
  const { type = '' } = useParams();
  const [search] = useSearchParams();
  const jobId = search.get('job');
  if (type === 'send') return <SendPanel key={jobId} jobId={jobId} />;
  if (!Object.hasOwn(KIND_WORDS, type)) return <Navigate to="/claude-drafts" replace />;
  return <AskPage key={`${type} ${search}`} type={type as JobTypeName} jobId={jobId} unitId={search.get('unit')} outlineId={search.get('outline')} />;
}

/** Where she came from. */
interface From {
  unitId: string | null;
  outlineId: string | null;
}

function AskPage({ type, jobId, ...from }: From & { type: JobTypeName; jobId: string | null }) {
  const title = `${jobId === null ? 'Ask Claude' : 'Change your request'} for ${KIND_WORDS[type]}`;
  return (
    <main className="screen">
      <p className="back">
        <Link to="/claude-drafts">Back to Claude drafts</Link>
      </p>
      <h1 tabIndex={-1} ref={focusHeading}>
        {title}
      </h1>
      {!formFor(type) ? (
        <p className="help">The form for this will be here.</p>
      ) : (
        <>
          <p className="help">Claude sees what you type here. Do not put in anything about a student.</p>
          {jobId === null ? (
            <Fill type={type} jobId={null} ask={null} {...from} />
          ) : (
            <Change type={type} jobId={jobId} />
          )}
        </>
      )}
    </main>
  );
}

/** Reads the request once. What she types then stays, whatever becomes of it. */
function Change({ type, jobId }: { type: JobTypeName; jobId: string }) {
  const { data: ask, error } = useQuery('handoff:getAsk', { jobId }, []);
  if (ask && ask.type !== type) return <Navigate to={`/claude-drafts/ask/${ask.type}?${new URLSearchParams({ job: jobId })}`} replace />;
  return ask ? <Fill type={type} jobId={jobId} ask={ask} unitId={null} outlineId={null} /> : <ErrorText text={error} />;
}

/** Waits for the units, because the form starts with the name of the one she came from. */
function Fill({ type, jobId, ask, unitId, outlineId }: From & { type: JobTypeName; jobId: string | null; ask: Ask | null }) {
  const library = useQuery('library:get', undefined, ['course', 'unit']);
  if (!library.data && !library.error) return null;
  const units = library.data?.courses.flatMap((course) =>
    course.units.map(({ id, name }) => ({ id, name, label: `${course.name}: ${name}` })),
  );
  const Form = formFor(type)!;
  return <Form jobId={jobId} ask={ask} unit={units?.find(({ id }) => id === unitId) ?? null} outlineId={outlineId} units={units} />;
}
