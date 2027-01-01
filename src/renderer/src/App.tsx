import { useEffect, useRef, useState, type ReactElement } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { invoke } from './api';
import { Banners } from './components/Banners';
import { CommandPalette, isPaletteShortcut, PALETTE_SHORTCUT } from './components/CommandPalette';
import { ErrorText } from './components/ErrorText';
import { SHOW_EXPORT } from './components/ExportPanel';
import { Sidebar } from './components/Sidebar';
import { useVaultStatus } from './hooks/useVaultStatus';
import { registerPaletteCommand, ROUTES } from './routes';
import { FirstRun } from './screens/FirstRun';
import { Placeholder } from './screens/Placeholder';
import { Settings } from './screens/Settings';
import { Today } from './screens/Today';
import { Unlock } from './screens/Unlock';

export function App() {
  const status = useVaultStatus();
  const state = status === 'unknown' ? undefined : status?.state;

  // Every unlock lands on Today.
  useEffect(() => {
    if (state === 'locked') window.history.replaceState(null, '', '#/today');
  }, [state]);

  if (status === 'unknown') {
    return (
      <main className="card">
        <h1>Teacher's Helper</h1>
        <ErrorText text="Teacher's Helper could not check your data. Quit it and open it again." />
      </main>
    );
  }
  switch (state) {
    case 'none':
      return <FirstRun />;
    case 'locked':
      return <Unlock />;
    case 'unlocked':
      return (
        <HashRouter>
          <Shell />
        </HashRouter>
      );
    default:
      return null;
  }
}

/** The screens that are built. The others say that they arrive later. */
const SCREENS: Record<string, ReactElement> = {
  '/today': <Today />,
  '/settings': <Settings />,
};

// If the lock fails, the main process sends the banner that says so.
const lock = () => void invoke('vault:lock', undefined);

/** The frame around every screen. It is on the page only while the vault is unlocked. */
function Shell() {
  const [searching, setSearching] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  useEffect(
    () =>
      registerPaletteCommand({
        id: 'back-up-now',
        label: 'Back up now',
        run: () => {
          // A failure raises the banner. Settings shows when the last backup was made.
          void invoke('backup:runNow', undefined).catch(() => {});
          void navigate('/settings');
        },
      }),
    [navigate],
  );

  useEffect(
    () =>
      registerPaletteCommand({
        id: 'export-everything',
        label: 'Export everything',
        run: () => void navigate('/settings', { state: SHOW_EXPORT }),
      }),
    [navigate],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isPaletteShortcut(event)) return;
      event.preventDefault();
      setSearching(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    content.current?.scrollTo(0, 0);
    // What had focus can go with the old screen. Tab must then start in the new one.
    if (document.activeElement === document.body) content.current?.focus();
  }, [pathname]);

  return (
    <div className="shell">
      <Sidebar />
      <div className="shell-main">
        <header className="top-bar">
          <button type="button" className="search" onClick={() => setSearching(true)}>
            Search <kbd aria-hidden="true">{PALETTE_SHORTCUT}</kbd>
          </button>
          <button type="button" onClick={lock}>
            Lock
          </button>
        </header>
        <Banners />
        <div className="content" ref={content} tabIndex={-1}>
          <Routes>
            {ROUTES.map(({ path, label }) => (
              <Route key={path} path={path} element={SCREENS[path] ?? <Placeholder label={label} />} />
            ))}
            <Route path="*" element={<Navigate to="/today" replace />} />
          </Routes>
        </div>
      </div>
      {searching && <CommandPalette onLock={lock} onClose={() => setSearching(false)} />}
    </div>
  );
}
