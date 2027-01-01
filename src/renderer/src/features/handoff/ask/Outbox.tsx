import { useId } from 'react';

/** What she has asked for and not sent. */
export function Outbox() {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>Not sent yet</h2>
      <p className="help">What you ask Claude for will wait here until you send it.</p>
    </section>
  );
}
