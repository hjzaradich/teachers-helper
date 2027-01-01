import { useRef, useState } from 'react';
import type { Unit } from '../../../../shared/contract/library';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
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
          onClick={() => setAsking(true)}
        >
          Forget this unit…
        </button>
      </div>
      {asking && (
        <Question
          text={`Forget “${unit.name}”? This takes the unit off the list. Its labs and tasks stay, but without a unit. No file is deleted.`}
          yes="Forget unit"
          no="Keep it"
          onYes={() => void forget()}
          onNo={keep}
        />
      )}
      <ErrorText text={error} />
    </div>
  );
}
