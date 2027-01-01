import { focusHeading } from '../../../focus-heading';

export function DraftPage() {
  return (
    <main className="screen">
      <h1 tabIndex={-1} ref={focusHeading}>
        Draft from Claude
      </h1>
      <p className="help">The draft will be here, for you to check, change and approve.</p>
    </main>
  );
}
