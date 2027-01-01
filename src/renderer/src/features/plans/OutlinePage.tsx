import { focusHeading } from '../../focus-heading';
import { OutlineEditor } from './OutlineEditor';
import './style.css';

export function OutlinePage() {
  return (
    <main className="screen">
      <h1 tabIndex={-1} ref={focusHeading}>
        Lesson outline
      </h1>
      <OutlineEditor />
    </main>
  );
}
