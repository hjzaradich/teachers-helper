import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import type { IpcInvoke } from '../../../../shared/ipc-contract';
import { invoke, messageOf, on } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { useAction } from '../../hooks/useAction';
import { onEscape } from '../../on-escape';
import { CaptureBox } from './CaptureBox';
import { fitWindow } from './fit';

const WRONG_PASSCODE = 'That passcode is not right.';
const OPEN_THE_APP =
  "Your data cannot be opened from here. Open Teacher's Helper and unlock it there to see what to do.";

/** A click beside the field must not take the focus from it, or Enter and Escape would do nothing. */
function keepFocus(event: MouseEvent) {
  if (!(event.target as Element).closest('input, button')) event.preventDefault();
}

/** The box while unlocked. At a lock it goes off the page, and with it all that was typed or shown. */
export function Capture() {
  const [state, setState] = useState<IpcInvoke['capture:state'][1]>();
  const [error, setError] = useState<string | null>(null);
  const content = useRef<HTMLElement>(null);

  useEffect(() => {
    const observer = new ResizeObserver(fitWindow);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // A change that arrives before the first answer is the newer of the two.
    let locked: boolean | undefined;
    const stop = on('vault:state', (vault) => {
      locked = vault.state !== 'unlocked';
      setState((current) => current && { ...current, locked: locked! });
    });
    invoke('capture:state', undefined).then(
      (first) => setState({ ...first, locked: locked ?? first.locked }),
      (thrown) => setError(messageOf(thrown)),
    );
    return stop;
  }, []);

  return (
    <main className="capture" ref={content} onMouseDown={keepFocus}>
      <ErrorText text={error} />
      {state && (state.locked ? <UnlockForm /> : <CaptureBox suggestDictation={state.suggestDictation} />)}
    </main>
  );
}

function UnlockForm() {
  const [passcode, setPasscode] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const { error, run } = useAction();
  const errorId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await invoke('vault:unlock', { passcode });
      if (result.ok) return; // the box comes in place of this
      if (result.reason !== 'wrong-passcode') return OPEN_THE_APP;
      // After a change that was cut off, the passcode may be the one from before or after it. The app says so.
      if ((await invoke('vault:status', undefined)).unfinishedChange) return OPEN_THE_APP;
      field.current?.select(); // ready to be typed over
      return WRONG_PASSCODE;
    });
  };
  const close = onEscape(() => {
    setPasscode('');
    void invoke('capture:close', undefined);
  });

  return (
    <form onSubmit={submit} onKeyDown={close}>
      <h1>Teacher's Helper is locked</h1>
      <Field
        label="Passcode"
        ref={field}
        value={passcode}
        onChange={setPasscode}
        errorId={error === WRONG_PASSCODE ? errorId : undefined}
        autoFocus
      />
      <ErrorText text={error} id={errorId} />
      <div className="actions">
        <button className="primary">Unlock</button>
      </div>
    </form>
  );
}
