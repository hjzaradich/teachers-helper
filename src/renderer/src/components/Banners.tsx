import { useSyncExternalStore } from 'react';
import { invoke, on } from '../api';

const RECOVERY_CODE_BROKEN =
  'Your recovery code may no longer work, because a file was damaged. Make a new one in Settings, under Security.';

let banners: readonly { id: string; text: string }[] = [];
const listeners = new Set<() => void>();

function setBanners(next: typeof banners) {
  banners = next;
  for (const listener of listeners) listener();
}

/** Shows a line across the top of every screen until it is cleared. The same id again replaces it. */
export function showBanner(id: string, text: string): void {
  setBanners([...banners.filter((banner) => banner.id !== id), { id, text }]);
}

export function clearBanner(id: string): void {
  setBanners(banners.filter((banner) => banner.id !== id));
}

// Here and not in a component: the main process tells a page about an earlier failure as soon as
// it has loaded, which can be before anything is on screen.
on('save:error', ({ message }) => showBanner('save', message));
on('save:ok', () => clearBanner('save'));
on('backup:error', ({ message }) => showBanner('backup', message));
on('backup:changed', async () => {
  const status = await invoke('backup:status', undefined).catch(() => null);
  if (status?.lastError === null) clearBanner('backup');
});
// A page that loads while the data is open was not there for the unlock.
void invoke('vault:status', undefined).then(
  ({ recoveryCodeBroken }) => recoveryCodeBroken && showBanner('recovery', RECOVERY_CODE_BROKEN),
  () => {}, // App says that it could not ask
);
// What a restore left to say is out of date once the data is open.
on('vault:state', ({ state, recoveryCodeBroken }) => {
  if (state === 'unlocked') clearBanner('restore');
  if (recoveryCodeBroken) showBanner('recovery', RECOVERY_CODE_BROKEN);
  else clearBanner('recovery');
  // At the next lock, not at an unlock: what was lost to a lock is said after that lock, and must stay.
  if (state === 'locked') {
    clearBanner('practice');
    clearBanner('autosave');
  }
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** All banners, or `only` the one with that id. */
export function Banners({ only }: { only?: string }) {
  const all = useSyncExternalStore(subscribe, () => banners);
  const shown = only ? all.filter(({ id }) => id === only) : all;
  // The empty element stays, so that a screen reader announces what is put in it.
  return (
    <div className="banners" role="status">
      {shown.map(({ id, text }) => (
        <p key={id}>{text}</p>
      ))}
    </div>
  );
}
