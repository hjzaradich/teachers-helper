import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { createHashRouter, Navigate, Outlet, RouterProvider, useLocation, useNavigate } from 'react-router';
import { invoke } from './api';
import { Banners } from './components/Banners';
import { CommandPalette, isPaletteShortcut, PALETTE_SHORTCUT, paletteIsOpen } from './components/CommandPalette';
import { ErrorText } from './components/ErrorText';
import { SHOW_EXPORT } from './components/ExportPanel';
import { Sidebar } from './components/Sidebar';
import { ClassView, ClassViewBoundary, ClassViewTrouble, EnterClassView } from './features/class-view/ClassView';
import { GroupSettings } from './features/class-view/GroupSettings';
import { findPlace, forgetPlace, usePlace } from './features/class-view/visit';
import { Conference } from './features/conference/Conference';
import { SheetPage } from './features/conference/SheetPage';
import { Grading } from './features/grading/Grading';
import { Palette as GradingPalette } from './features/grading/Palette';
import { ClaudeDrafts } from './features/handoff/ClaudeDrafts';
import { Palette as DraftsPalette } from './features/handoff/Palette';
import { Palette as LabsPalette } from './features/labs/Palette';
import { Palette as LibraryPalette } from './features/library/Palette';
import { Classes } from './features/people/Classes';
import { Palette as PeoplePalette } from './features/people/Palette';
import { StudentPage } from './features/people/StudentPage';
import { Palette as PlansPalette } from './features/plans/Palette';
import { Checklists } from './features/today/Checklists';
import { Palette as TodayPalette } from './features/today/Palette';
import { SchoolSetup } from './features/today/SchoolSetup';
import { useVaultStatus } from './hooks/useVaultStatus';
import { ROUTES, useAddPaletteCommands } from './routes';
import { FirstRun } from './screens/FirstRun';
import { Placeholder } from './screens/Placeholder';
import { Settings } from './screens/Settings';
import { Teaching } from './screens/Teaching';
import { Today } from './screens/Today';
import { Unlock } from './screens/Unlock';

const CANNOT_SHOW = (
  <main className="card">
    <h1>Teacher's Helper</h1>
    <ErrorText text="Teacher's Helper could not show this. Quit it and open it again." />
  </main>
);

const goToday = () => router.navigate('/today', { replace: true });

export function App() {
  const status = useVaultStatus();
  const state = status === 'unknown' ? undefined : status?.state;
  const classView = usePlace();

  // Every unlock lands on Today, or in class view if that is on. Until that is known nothing is drawn.
  useEffect(() => {
    if (state === 'locked') {
      forgetPlace();
      void goToday();
    }
    if (state === 'unlocked') void findPlace();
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
      if (classView === 'unknown') return null;
      if (classView && 'trouble' in classView) return <ClassViewTrouble text={classView.trouble} goToday={goToday} />;
      if (classView) {
        return (
          <ClassViewBoundary goToday={goToday}>
            <ClassView shown={classView} goToday={goToday} />
          </ClassViewBoundary>
        );
      }
      return <RouterProvider router={router} onError={(error) => console.error('A screen could not be shown', error)} />;
    default:
      return null;
  }
}

/** The areas that are built. The others say that they arrive later. */
const SCREENS: Record<string, ReactElement> = {
  '/today': <Today />,
  '/classes': <Classes />,
  '/grading': <Grading />,
  '/teaching': <Teaching />,
  '/claude-drafts': <ClaudeDrafts />,
  '/school-setup': <SchoolSetup />,
  '/settings': <Settings />,
};

// Not <HashRouter>: with that, a screen could not use useBlocker to ask before changes are lost.
const router = createHashRouter([
  {
    element: <Shell />,
    errorElement: CANNOT_SHOW,
    children: [
      {
        // Takes the place of a screen that fails. The sidebar and Lock stay.
        errorElement: (
          <main className="screen">
            <ErrorText text="This screen could not be shown. Open another one, or try this one again." />
          </main>
        ),
        children: [
          // With /*, so that an area can have pages of its own, as Teaching does.
          ...ROUTES.map(({ path, label }) => ({
            path: `${path}/*`,
            element: SCREENS[path] ?? <Placeholder label={label} />,
          })),
          { path: '/today/checklists', element: <Checklists /> },
          // These win over /classes/*.
          { path: '/classes/students/:id', element: <StudentPage /> },
          { path: '/classes/students/:id/conference', element: <SheetPage /> },
          { path: '/classes/:id/conference', element: <Conference /> },
          { path: '/classes/:id/groups', element: <GroupSettings /> },
          { path: '*', element: <Navigate to="/today" replace /> },
        ],
      },
    ],
  },
  {
    // Outside the shell: no sidebar, search box or banners on the projector.
    path: '/class-view/:classId',
    element: <EnterClassView />,
    errorElement: CANNOT_SHOW,
  },
]);

// If the lock fails, the main process sends the banner that says so.
const lock = () => void invoke('vault:lock', undefined);

/** The frame around every screen. It is on the page only while the vault is unlocked. */
function Shell() {
  // The number of the search box that is open. It changes each time, so that a box that has closed, which the page hears
  // of a little later, cannot take away the next one.
  const [searching, setSearching] = useState<number | null>(null);
  const search = useCallback(() => {
    if (!paletteIsOpen()) setSearching((last) => (last ?? 0) + 1);
  }, []);
  const content = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  useAddPaletteCommands(
    useMemo(
      () => [
        {
          id: 'back-up-now',
          label: 'Back up now',
          run: () => {
            // A failure raises the banner. Settings shows when the last backup was made.
            void invoke('backup:runNow', undefined).catch(() => {});
            void navigate('/settings');
          },
        },
        {
          id: 'export-everything',
          label: 'Export everything',
          run: () => void navigate('/settings', { state: SHOW_EXPORT }),
        },
      ],
      [navigate],
    ),
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isPaletteShortcut(event)) return;
      event.preventDefault();
      search();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [search]);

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
          <button type="button" className="search" onClick={search}>
            Search <kbd aria-hidden="true">{PALETTE_SHORTCUT}</kbd>
          </button>
          <button type="button" onClick={lock}>
            Lock
          </button>
        </header>
        <Banners />
        <div className="content" ref={content} tabIndex={-1}>
          <Outlet />
        </div>
      </div>
      <TodayPalette />
      <LibraryPalette />
      <LabsPalette />
      <PlansPalette />
      <DraftsPalette />
      <PeoplePalette />
      <GradingPalette />
      {searching !== null && (
        <CommandPalette
          key={searching}
          onLock={lock}
          onClose={() => setSearching((open) => (open === searching ? null : open))}
        />
      )}
    </div>
  );
}
