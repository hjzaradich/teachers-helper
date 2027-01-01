import { useId, useState } from 'react';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { savedText } from '../../saved-text';

/** The page about how the app handles data, to hand to whoever approves apps at the school. */
export function DataSummary() {
  const [savedAs, setSavedAs] = useState<string | null>(null);
  const { error, run } = useAction();
  const headingId = useId();

  const output = (to: 'printer' | 'file') =>
    run(async () => {
      setSavedAs(null);
      setSavedAs((await invoke('dataSummary:print', { to })).savedAs);
    });

  return (
    <section className="data-summary" aria-labelledby={headingId}>
      <h2 id={headingId}>For whoever approves apps at your school</h2>
      <p>One page on what this app stores, where it is kept, and that it makes no network connections.</p>
      {/* Not disabled while printing, which would lose the focus. A second click does nothing. */}
      <div className="controls">
        <button type="button" onClick={() => void output('printer')}>
          Print
        </button>
        <button type="button" onClick={() => void output('file')}>
          Save as PDF
        </button>
      </div>
      <ErrorText text={error} />
      {/* The empty element stays, so that a screen reader announces what is put in it. */}
      <div role="status">{savedAs && <p>{savedText(savedAs)}</p>}</div>
    </section>
  );
}
