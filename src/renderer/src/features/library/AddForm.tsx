import { useId, useState, type FormEvent, type RefObject } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { useAction } from '../../hooks/useAction';

interface AddFormProps {
  label: string;
  button: string;
  onAdd(name: string): Promise<void>;
  field?: RefObject<HTMLInputElement | null>;
  autoFocus?: boolean;
}

/** One name and a button. The name stays if it could not be added. */
export function AddForm({ label, button, onAdd, field, autoFocus }: AddFormProps) {
  const [name, setName] = useState('');
  const { error, run } = useAction();
  const errorId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === '') return;
    void run(async () => {
      await onAdd(name);
      setName((typedSince) => (typedSince === name ? '' : typedSince));
    });
  };

  return (
    <form className="add" onSubmit={submit}>
      <div className="add-line">
        <Field
          label={label}
          type="text"
          ref={field}
          value={name}
          onChange={setName}
          errorId={error ? errorId : undefined}
          autoFocus={autoFocus}
        />
        <button type="submit">{button}</button>
      </div>
      <ErrorText text={error} id={errorId} />
    </form>
  );
}
