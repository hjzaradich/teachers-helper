import { useEffect, useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';

interface SavedCheckProps {
  label: string;
  /** The id of a text that explains it. */
  describedBy?: string;
  /** As it is stored. */
  checked: boolean;
  /** The answer `checked` was read from, to notice when it has been read again. */
  answer: unknown;
  save(checked: boolean): Promise<void>;
}

/** A box that is saved as soon as she ticks it. */
export function SavedCheck({ label, describedBy, checked, answer, save }: SavedCheckProps) {
  // What she just chose, shown until the stored value is the same.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const { error, run } = useAction();
  useEffect(() => setChosen((current) => (current === checked ? null : current)), [answer, checked]);

  const choose = (next: boolean) =>
    run(async () => {
      setChosen(next);
      try {
        await save(next);
      } catch (thrown) {
        setChosen(null);
        throw thrown;
      }
    });

  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          aria-describedby={describedBy}
          checked={chosen ?? checked}
          onChange={(event) => void choose(event.target.checked)}
        />
        {label}
      </label>
      <ErrorText text={error} />
    </>
  );
}
