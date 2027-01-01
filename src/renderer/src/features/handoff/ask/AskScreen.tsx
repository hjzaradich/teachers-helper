import { Navigate, useParams } from 'react-router';
import type { JobTypeName } from '../../../../../shared/contract/handoff';
import { focusHeading } from '../../../focus-heading';
import { KIND_WORDS } from '../words';

export function AskScreen() {
  const { type = '' } = useParams();
  if (!Object.hasOwn(KIND_WORDS, type)) return <Navigate to="/claude-drafts" replace />;
  return (
    <main className="screen" key={type}>
      <h1 tabIndex={-1} ref={focusHeading}>
        Ask Claude for {KIND_WORDS[type as JobTypeName]}
      </h1>
      <p className="help">The form for this will be here.</p>
    </main>
  );
}
