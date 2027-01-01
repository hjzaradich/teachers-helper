import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import './style.css';

/** As typed: an empty text for a day that is not filled in. */
interface Typed {
  firstDay: string;
  lastDay: string;
  gradingPeriods: string[];
}

/** The School dates section of Settings. */
export function SchoolDatesPanel() {
  const { data, error: loadError } = useQuery('schoolDates:get', undefined, ['school_date']);
  // What she has changed. It stays after saving, as what she typed is then what is saved.
  const [typed, setTyped] = useState<Typed | null>(null);
  const [saved, setSaved] = useState(false);
  const { error, run } = useAction();
  const headingId = useId();
  const add = useRef<HTMLButtonElement>(null);
  const periods = useRef<HTMLUListElement>(null);
  const [added, setAdded] = useState(false);

  const dates: Typed | undefined =
    typed ??
    (data && { firstDay: data.firstDay ?? '', lastDay: data.lastDay ?? '', gradingPeriods: data.gradingPeriods });

  useEffect(() => {
    if (!added) return;
    periods.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus();
    setAdded(false);
  }, [added]);

  const change = (next: Typed) => {
    setSaved(false);
    setTyped(next);
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!dates) return;
    void run(async () => {
      setSaved(false);
      const gradingPeriods = dates.gradingPeriods.filter((date) => date !== '').sort();
      await invoke('schoolDates:set', {
        firstDay: dates.firstDay || null,
        lastDay: dates.lastDay || null,
        gradingPeriods,
      });
      setTyped({ ...dates, gradingPeriods });
      setSaved(true);
    });
  };

  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>School dates</h2>
      <p className="help">Checklists for the start and end of the year, and for each grading period, go by these.</p>
      {dates && (
        <form className="narrow-form school-dates" onSubmit={save}>
          <Field
            label="First day of school"
            type="date"
            value={dates.firstDay}
            onChange={(firstDay) => change({ ...dates, firstDay })}
          />
          <Field
            label="Last day of school"
            type="date"
            value={dates.lastDay}
            onChange={(lastDay) => change({ ...dates, lastDay })}
          />
          <ul ref={periods}>
            {dates.gradingPeriods.map((date, index) => (
              <li key={index}>
                <Field
                  label={`Grading period ${index + 1} starts`}
                  type="date"
                  value={date}
                  onChange={(value) =>
                    change({ ...dates, gradingPeriods: dates.gradingPeriods.map((d, i) => (i === index ? value : d)) })
                  }
                />
                <button
                  type="button"
                  aria-label={`Remove grading period ${index + 1}`}
                  onClick={() => {
                    change({ ...dates, gradingPeriods: dates.gradingPeriods.filter((_, i) => i !== index) });
                    add.current?.focus(); // its button is going
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            ref={add}
            onClick={() => {
              change({ ...dates, gradingPeriods: [...dates.gradingPeriods, ''] });
              setAdded(true);
            }}
          >
            Add a grading period
          </button>
          <ErrorText text={error} />
          <div className="actions">
            {/* Always there, so that the word is announced when it comes. */}
            <span role="status" className="help">
              {saved && 'Saved.'}
            </span>
            <button type="submit">Save school dates</button>
          </div>
        </form>
      )}
      <ErrorText text={loadError} />
    </section>
  );
}
