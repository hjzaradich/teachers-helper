import { useId } from 'react';
import { useQuery } from '../hooks/useQuery';
import { ErrorText } from './ErrorText';

export function AboutPanel() {
  const version = useQuery('app:version', undefined, []);
  const headingId = useId();
  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>About</h2>
      {version.data && <p>Version {version.data}</p>}
      <ErrorText text={version.error} />
    </section>
  );
}
