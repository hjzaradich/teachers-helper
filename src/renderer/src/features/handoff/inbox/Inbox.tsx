import { focusHeading } from '../../../focus-heading';
import { Outbox } from '../ask/Outbox';

export function Inbox() {
  return (
    <main className="screen">
      <h1 tabIndex={-1} ref={focusHeading}>
        Claude drafts
      </h1>
      <p className="help">Drafts from Claude will be listed here. You check each one before you use it.</p>
      <Outbox />
    </main>
  );
}
