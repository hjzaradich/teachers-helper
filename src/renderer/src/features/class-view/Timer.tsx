import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { useAction } from '../../hooks/useAction';
import { clockText, goOn, MOST_MINUTES, pause, setSound, start, stop, useSound, useTimer } from './timer-state';

const READY = [1, 3, 5, 10];

export function Timer() {
  const timer = useTimer();
  const sound = useSound();
  const [typed, setTyped] = useState('');
  const { error, run } = useAction();
  const startMinutes = (minutes: number) => void run(() => start(minutes * 60_000));

  const startTyped = (event: FormEvent) => {
    event.preventDefault();
    const minutes = Number(typed);
    if (Number.isInteger(minutes) && minutes >= 1 && minutes <= MOST_MINUTES) return startMinutes(minutes);
    void run(async () => `Type a whole number of minutes, from 1 to ${MOST_MINUTES}.`);
  };

  // The buttons change with what the timer does. The focus must not go with the one that was pressed.
  const buttons = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) buttons.current?.querySelector('button')?.focus();
  }, [timer.at]);

  return (
    <section className="class-view-timer" aria-label="Timer">
      {timer.at === 'up' ? (
        <p className="class-view-up">Time is up</p>
      ) : (
        <p className="class-view-clock" role="timer" data-at={timer.at}>
          {timer.at === 'idle' ? '0:00' : clockText(timer.left)}
        </p>
      )}
      <div className="class-view-controls" ref={buttons}>
        {timer.at === 'running' || timer.at === 'paused' ? (
          <>
            {timer.at === 'running' ? (
              <button key="pause" type="button" className="primary" onClick={() => void run(pause)}>
                Pause
              </button>
            ) : (
              <button key="go-on" type="button" className="primary" onClick={() => void run(goOn)}>
                Go on
              </button>
            )}
            <button type="button" onClick={() => void run(stop)}>
              Stop
            </button>
          </>
        ) : (
          <>
            {READY.map((minutes) => (
              <button key={minutes} type="button" onClick={() => startMinutes(minutes)}>
                {minutes === 1 ? '1 minute' : `${minutes} minutes`}
              </button>
            ))}
            <form onSubmit={startTyped} noValidate>
              <Field label="Minutes" type="number" min={1} max={MOST_MINUTES} value={typed} onChange={setTyped} />
              <button>Start</button>
            </form>
          </>
        )}
      </div>
      <label className="check">
        <input type="checkbox" checked={sound} onChange={(event) => setSound(event.target.checked)} />
        Play a sound at the end
      </label>
      <ErrorText text={error} />
    </section>
  );
}
