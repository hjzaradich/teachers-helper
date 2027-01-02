import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { invoke } from '../api';
import { useAction } from '../hooks/useAction';
import { clearBanner, showBanner } from './Banners';
import { ErrorText } from './ErrorText';
import { Field } from './Field';

/** Navigating to Settings with this state goes straight to the export. */
export const SHOW_EXPORT = { show: 'export' };

const WRONG_PASSCODE = 'That passcode is not right.';
const WRITE_FAILED = 'The export could not be written. Check that the folder is still there and that its disk has room.';

const LOCKED =
  'The app locked before the export was finished. The export was ended, and nothing of it was left in the folder. Export again in Settings.';
const LEFT_BEHIND =
  "The export was not finished, and what was written could not be removed. It is not encrypted. In the folder you chose, delete the newest folder that begins with Teacher's Helper export.";
const FINISHED = 'The export is finished. It is in the folder you chose, and it is not encrypted.';
const BANNER = 'export';
const LEFT_BEHIND_BANNER = 'export-left-behind';

export function ExportPanel() {
  const [passcode, setPasscode] = useState('');
  const [exportedTo, setExportedTo] = useState<string | null>(null);
  const { error, run } = useAction();
  const [exporting, setExporting] = useState(false);
  const { panel, field } = useShownOnRequest();
  const onPage = useOnPage();
  const headingId = useId();
  const errorId = useId();

  // How the last export ended has been read by now. What was left behind may still be there.
  useEffect(() => clearBanner(BANNER), []);

  const exportEverything = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      setExporting(true);
      try {
        return await chooseFolderAndExport();
      } finally {
        setExporting(false);
      }
    });
  };

  const chooseFolderAndExport = async () => {
    setExportedTo(null);
    // Checked before the folder dialog, so that she is not asked for a folder and then turned away.
    // The export checks again.
    if (!(await invoke('vault:checkPasscode', { passcode })).ok) return WRONG_PASSCODE;
    const targetDir = await invoke('dialog:pickFolder', { title: 'Export everything' });
    // A lock takes the panel off the page. What was asked before it is dropped.
    if (targetDir === null || !onPage.current) return;
    clearBanner(BANNER);
    clearBanner(LEFT_BEHIND_BANNER);
    const result = await invoke('export:all', { passcode, targetDir });
    if (!result.ok) {
      if (result.reason === 'wrong-passcode') return WRONG_PASSCODE;
      if (result.reason === 'left-behind') return showBanner(LEFT_BEHIND_BANNER, LEFT_BEHIND);
      if (result.reason === 'locked') return showBanner(BANNER, LOCKED);
      return onPage.current ? WRITE_FAILED : showBanner(BANNER, WRITE_FAILED);
    }
    if (!onPage.current) return showBanner(BANNER, FINISHED);
    setPasscode('');
    setExportedTo(result.path);
  };

  return (
    <section className="panel" aria-labelledby={headingId} ref={panel}>
      <h2 id={headingId}>Export everything</h2>
      <p>Saves a copy of everything in the app as ordinary files, which other programs can open.</p>
      <p>It holds your student records: names, notes, scores, family contacts and work samples.</p>
      <p>This export is not encrypted. Anyone who can open the folder can read it.</p>
      <form className="narrow-form" onSubmit={exportEverything}>
        <Field
          label="Passcode"
          ref={field}
          value={passcode}
          onChange={setPasscode}
          errorId={error === WRONG_PASSCODE ? errorId : undefined}
        />
        <ErrorText text={error} id={errorId} />
        <button className="primary" disabled={exporting}>
          Choose folder and export
        </button>
      </form>
      {exportedTo && (
        <div className="exported">
          <p role="status">
            Exported to <span className="path">{exportedTo}</span>
          </p>
          <button type="button" onClick={() => void run(() => invoke('export:reveal', undefined))}>
            Show in Finder
          </button>
        </div>
      )}
    </section>
  );
}

/** False once the component has been taken off the page. */
function useOnPage() {
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  return onPage;
}

/** Brings the panel into view, with its field focused, when the search box asks for it. */
function useShownOnRequest() {
  const panel = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const { key, state, pathname } = useLocation();
  const navigate = useNavigate();
  const asked = (state as typeof SHOW_EXPORT | null)?.show === SHOW_EXPORT.show;
  // The request that is being answered. It outlasts the one in the history, which is cleared at once: coming back to
  // the screen later must not take the focus again.
  const [request, setRequest] = useState<string | null>(null);

  useEffect(() => {
    if (!asked) return;
    setRequest(key);
    void navigate(pathname, { replace: true, state: null });
  }, [asked, key, pathname, navigate]);

  useEffect(() => {
    const section = panel.current;
    const input = field.current;
    if (request === null || !section || !input) return;
    input.focus({ preventScroll: true });
    // What is above, such as the list of backups, can arrive later and push the panel down.
    const observer = new ResizeObserver(() => section.scrollIntoView({ block: 'nearest' }));
    observer.observe(section.parentElement!);
    const stop = () => observer.disconnect();
    input.addEventListener('blur', stop);
    window.addEventListener('wheel', stop); // she is looking elsewhere now
    return () => {
      stop();
      input.removeEventListener('blur', stop);
      window.removeEventListener('wheel', stop);
    };
  }, [request]);

  return { panel, field };
}
