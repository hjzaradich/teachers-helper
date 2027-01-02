import { useId, useState } from 'react';
import { ErrorText } from '../../../components/ErrorText';
import { useFieldProblem } from './fields';
import { MAX_TOPICS, type FieldProblem } from './limits';
import { Tick } from './MaterialPicker';

const LABEL = 'Things students got wrong before';

export const problemWithTopics = (ticked: string[]): FieldProblem | null =>
  ticked.length > MAX_TOPICS ? { field: 'topics', text: `has ${ticked.length} topics ticked. Keep it to ${MAX_TOPICS}` } : null;

interface TopicPickerProps {
  /** The topics of the comment bank, in the order they are offered. */
  bank: string[];
  /** Those that are in the request which she changes. They can stay there, also once they are gone from the bank. */
  before: string[];
  ticked: string[];
  onChange(ticked: string[]): void;
}

/** The topics that she can send along, word for word. Closed at first, because there are many and few requests need them. */
export function TopicPicker({ bank, before, ticked, onChange }: TopicPickerProps) {
  const helpId = useId();
  const { errorId, error } = useFieldProblem('topics', LABEL);
  const [open, setOpen] = useState(ticked.length > 0);
  const gone = before.filter((topic) => !bank.includes(topic));
  if (bank.length + gone.length === 0) return null;
  return (
    // An error opens it at once, so that the focus can go there.
    <details className="ask-topics" open={open || error !== null} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {LABEL}
        {ticked.length > 0 && ` (${ticked.length} ticked)`}
      </summary>
      <fieldset
        className="ask-ticks"
        aria-label={LABEL}
        tabIndex={-1}
        data-field="topics"
        aria-describedby={[helpId, errorId].filter(Boolean).join(' ')}
      >
        <div id={helpId}>
          <p>Only these words go to Claude. Do not tick a topic that names a student.</p>
          <p className="help">Tick up to {MAX_TOPICS} of them.</p>
        </div>
        <ErrorText text={error} id={errorId} />
        <ul>
          {[...bank, ...gone].map((topic) => (
            <Tick
              key={topic}
              name={topic}
              ticked={ticked.includes(topic)}
              about={bank.includes(topic) ? null : 'This topic is no longer in your comment bank.'}
              onTick={(on) => onChange(on ? [...ticked, topic] : ticked.filter((one) => one !== topic))}
            />
          ))}
        </ul>
      </fieldset>
    </details>
  );
}
