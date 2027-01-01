import { useRef, useState } from 'react';
import type { Unit } from '../../../../shared/contract/library';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';

/** Says that a unit's folder is gone, with a way to take the unit off the list that asks first. */
export function ForgetUnit({ unit, onForgotten }: { unit: Unit; onForgotten(): void }) {
  const [asking, setAsking] = useState(false);
  const ask = useRef<HTMLButtonElement>(null);
  const { error, run } = useAction();

  const forget = () =>
    run(async () => {
      await invoke('library:forgetUnit', { id: unit.id });
      onForgotten();
    });
  const keep = () => {
    setAsking(false);
    ask.current?.focus();
  };

  return (
    <div className="missing">
      <div className="row">
        <span>Its folder cannot be found. Put it back in Finder to go on with it.</span>
        <button
          type="button"
          ref={ask}
          aria-label={`Forget this unit… (${unit.name})`}
          aria-expanded={asking}
          onClick={() => setAsking(!asking)}
        >
          Forget this unit…
        </button>
      </div>
      {asking && (
        <div className="asking">
          <p>
            This takes the unit off the list. Its labs and tasks stay, but without a unit. No file is deleted.
          </p>
          <div className="actions">
            <button type="button" onClick={keep}>
              Keep it
            </button>
            <button type="button" className="primary" onClick={() => void forget()}>
              Forget {unit.name}
            </button>
          </div>
        </div>
      )}
      <ErrorText text={error} />
    </div>
  );
}
