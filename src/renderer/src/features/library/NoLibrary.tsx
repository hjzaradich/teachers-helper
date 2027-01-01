import { useId } from 'react';
import { Link } from 'react-router';
import { ALLOW_FOLDER } from '../../../../shared/allow-folder';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';

/** In place of the ways to add things, while the library folder cannot be read. */
export function NoLibrary() {
  const { error, run } = useAction();
  const headingId = useId();
  return (
    <section className="no-library" aria-labelledby={headingId}>
      <h2 id={headingId}>Your library folder cannot be opened</h2>
      <p>
        If it is on a drive, plug the drive in. If you moved or renamed the folder, choose it again in Settings. Your
        courses and units are kept.
      </p>
      <p>{ALLOW_FOLDER}</p>
      <div className="row">
        <button type="button" onClick={() => void run(() => invoke('library:rescan', undefined))}>
          Try again
        </button>
        <Link to="/settings">Open Settings</Link>
      </div>
      <ErrorText text={error} />
    </section>
  );
}
