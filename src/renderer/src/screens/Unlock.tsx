import { useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { isLongEnough } from '../../../shared/passcode';
import type { UnlockResult } from '../../../shared/types';
import { invoke } from '../api';
import { ErrorText } from '../components/ErrorText';
import { Field } from '../components/Field';
import { useAction } from '../hooks/useAction';

const NEWER_VERSION =
  "This data was last opened by a newer version of Teacher's Helper. Install the newest version to open it.";

/** What to say about an attempt, or nothing if it worked: App then shows the next screen. */
function explain(result: UnlockResult, wrongSecret: string): string | undefined {
  if (result.ok) return undefined;
  switch (result.reason) {
    case 'wrong-passcode':
      return wrongSecret;
    case 'newer-version':
      return NEWER_VERSION;
    case 'corrupt':
      return 'Your data file is damaged and cannot be opened.';
  }
}

export function Unlock() {
  const [withRecovery, setWithRecovery] = useState(false);
  const swap = (event: MouseEvent) => {
    event.preventDefault();
    setWithRecovery(!withRecovery);
  };
  return (
    <main className="card">
      <h1>Teacher's Helper is locked</h1>
      {withRecovery ? <RecoveryForm /> : <PasscodeForm />}
      <p>
        <a href="#" onClick={swap}>
          {withRecovery ? 'Use my passcode' : 'Use my recovery code'}
        </a>
      </p>
    </main>
  );
}

function PasscodeForm() {
  const [passcode, setPasscode] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const { error, run } = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const problem = explain(await invoke('vault:unlock', { passcode }), 'That passcode is not right.');
      if (problem) field.current?.select(); // ready to be typed over
      return problem;
    });
  };

  return (
    <form onSubmit={submit}>
      <Field label="Passcode" ref={field} value={passcode} onChange={setPasscode} autoFocus />
      <ErrorText text={error} />
      <div className="actions">
        <button className="primary">Unlock</button>
      </div>
    </form>
  );
}

function RecoveryForm() {
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [again, setAgain] = useState('');
  const { error, run } = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () =>
      explain(
        await invoke('vault:unlockWithRecovery', { recoveryCode, newPasscode }),
        'That recovery code is not right.',
      ),
    );
  };

  return (
    <form onSubmit={submit}>
      <Field
        label="Recovery code"
        type="text"
        className="code"
        value={recoveryCode}
        onChange={setRecoveryCode}
        autoFocus
      />
      <Field label="New passcode" value={newPasscode} onChange={setNewPasscode} />
      <Field label="Type it again" value={again} onChange={setAgain} />
      <ErrorText text={error} />
      <div className="actions">
        <button className="primary" disabled={!isLongEnough(newPasscode) || again !== newPasscode}>
          Set passcode and unlock
        </button>
      </div>
    </form>
  );
}
