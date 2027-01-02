import { Link } from 'react-router';
import './style.css';

/** The whole window, outside the shell. Nothing of the app but this may be on the projector. */
export function ClassView() {
  return (
    <main className="screen">
      <h1>Class view</h1>
      <p className="help">This arrives in a later build.</p>
      <p>
        <Link to="/today">Leave class view</Link>
      </p>
    </main>
  );
}
