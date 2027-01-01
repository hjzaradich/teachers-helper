import { ErrorText } from '../../components/ErrorText';
import { problemText, statusText, useAdding } from './adding';

/** What is being added to a unit, and how that went. */
export function AddingText({ unitId }: { unitId: string }) {
  const adding = useAdding(unitId);
  return (
    <div className="adding">
      <p role="status">{statusText(adding)}</p>
      <ErrorText text={problemText(adding)} />
    </div>
  );
}
