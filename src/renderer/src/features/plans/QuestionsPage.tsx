import { focusHeading } from '../../focus-heading';
import { QuestionsEditor } from './QuestionsEditor';
import './style.css';

export function QuestionsPage() {
  return (
    <main className="screen">
      <h1 tabIndex={-1} ref={focusHeading}>
        Question set
      </h1>
      <QuestionsEditor />
    </main>
  );
}
