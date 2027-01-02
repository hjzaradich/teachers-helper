import { Link } from 'react-router';
import type { JobTypeName } from '../../../../../shared/contract/handoff';
import { KIND_WORDS } from '../words';
import { FORM_KINDS } from './forms';
import './ask.css';

interface AskLinksProps {
  unitId: string | null;
  /** Without a unit it is on the list of labs, unless this says otherwise. */
  kinds?: JobTypeName[];
}

/** The ways from a unit, or from a list, to the forms that ask Claude for a draft. */
export function AskLinks({ unitId, kinds = unitId === null ? ['lab-draft'] : FORM_KINDS }: AskLinksProps) {
  const unit = unitId === null ? '' : `?${new URLSearchParams({ unit: unitId })}`;
  return (
    <p className="ask-links">
      {kinds.map((kind) => (
        <Link key={kind} to={`/claude-drafts/ask/${kind}${unit}`}>
          Ask Claude for {KIND_WORDS[kind]}
        </Link>
      ))}
    </p>
  );
}
