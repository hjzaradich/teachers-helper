import { Link } from 'react-router';
import { KIND_WORDS } from '../words';

/** The ways from a unit, or from a list, to the forms that ask Claude for a draft. Only for a lab so far. */
export function AskLinks({ unitId }: { unitId: string | null }) {
  const unit = unitId === null ? '' : `?${new URLSearchParams({ unit: unitId })}`;
  return (
    <p>
      <Link to={`/claude-drafts/ask/lab-draft${unit}`}>Ask Claude for {KIND_WORDS['lab-draft']}</Link>
    </p>
  );
}
