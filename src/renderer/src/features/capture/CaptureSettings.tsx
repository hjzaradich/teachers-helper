import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { RECORDING, recordShortcut, shortcutLabel } from '../../../../shared/capture/shortcut';
import type { IpcInvoke } from '../../../../shared/ipc-contract';
import { invoke, messageOf } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import './settings.css';

const TAKEN = 'Another app is using that shortcut.';

const onMac = navigator.platform.startsWith('Mac');

/** The Quick capture section of Settings. */
export function CaptureSettings() {
  const [state, setState] = useState<IpcInvoke['capture:state'][1]>();
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [saved, setSaved] = useState(false);
  /** As `recording`, but true at once: a key can come before the page is drawn anew. */
  const listening = useRef(false);
  const helpId = useId();

  const failed = (thrown: unknown) => setError(messageOf(thrown));
  const load = () => invoke('capture:state', undefined).then(setState, failed);
  useEffect(() => void load(), []);

  const listen = (on: boolean) => {
    listening.current = on;
    setRecording(on);
    setError(null);
    setSaved(false);
  };

  const start = () => {
    if (listening.current) return;
    listen(true);
    // Until it is let go, its keys open the box and never get here.
    invoke('capture:setShortcut', { shortcut: RECORDING }).catch(failed);
  };

  const finish = async (shortcut: string) => {
    listen(false);
    try {
      const { ok } = await invoke('capture:setShortcut', { shortcut });
      const isNew = shortcut !== state?.shortcut;
      setSaved(ok && isNew);
      if (!ok && isNew) setError(TAKEN);
    } catch (thrown) {
      failed(thrown);
    }
    await load();
  };
  const cancel = () => {
    if (listening.current && state) void finish(state.shortcut);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!listening.current) return;
    const held = event.ctrlKey || event.altKey || event.metaKey || event.shiftKey;
    if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) return; // leaves, which cancels
    // Otherwise ⌘K would open the search box, and Enter press the button.
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (event.key === 'Escape' && !held) return cancel();
    const recorded = recordShortcut(event);
    if (!recorded) return;
    if ('refused' in recorded) setError(recorded.refused);
    else void finish(recorded.shortcut);
  };

  return (
    <section className="panel">
      <h2>Quick capture</h2>
      <p className="help">One line about a student, saved as a note, from any app.</p>
      {state && (
        <>
          <p className="capture-shortcut">
            Shortcut: <kbd data-testid="capture-shortcut">{shortcutLabel(state.shortcut, onMac)}</kbd>
          </p>
          <button type="button" aria-describedby={helpId} onClick={start} onKeyDown={onKeyDown} onBlur={cancel}>
            {recording ? 'Press the new shortcut' : 'Change shortcut'}
          </button>
          <p className="help" id={helpId}>
            {recording && 'Hold ⌃, ⌥ or ⌘ and press one other key. Escape keeps the old one.'}
          </p>
          <p role="status" className="help">
            {saved && 'Saved.'}
          </p>
          {state.shortcutTaken && !recording && !error && (
            // Not an alert: nothing has just gone wrong, and it is there every time she opens Settings.
            <p className="capture-taken">{TAKEN} Choose another one. New note in the menu bar still works.</p>
          )}
        </>
      )}
      <ErrorText text={error} />
    </section>
  );
}
