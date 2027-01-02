import { Fragment, useSyncExternalStore } from 'react';
import { invoke, on } from '../api';
import { mayBeOnProjector } from '../features/class-view/visit';
import { PracticeNote } from './PracticeNote';

const RECOVERY_CODE_BROKEN =
  'Your recovery code may no longer work, because a file was damaged. Make a new one in Settings, under Security.';

export const KEYS_CHANGED = 'Your new passcode and code are saved. The old ones no longer work here.';

/** `practice`: it is about a made-up student. */
let banners: readonly { id: string; text: string; practice: boolean }[] = [];
const listeners = new Set<() => void>();

function setBanners(next: typeof banners) {
  banners = next;
  for (const listener of listeners) listener();
}

/** Shows a line across the top of every screen until it is cleared. The same id again replaces it. */
export function showBanner(id: string, text: string, practice = false): void {
  setBanners([...banners.filter((banner) => banner.id !== id), { id, text, practice }]);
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
// Also for the lock screen: a lock can come while the backups after the change are still being made.
on('vault:keysChanged', () => showBanner('keys', KEYS_CHANGED));
// A page that loads while the data is open was not there for the unlock.
void invoke('vault:status', undefined).then(
  ({ recoveryCodeBroken }) => recoveryCodeBroken && showBanner('recovery', RECOVERY_CODE_BROKEN),
  () => {}, // App says that it could not ask
);
// What a restore left to say is out of date once the data is open.
on('vault:state', ({ state, recoveryCodeBroken }) => {
  if (state === 'unlocked') {
    clearBanner('restore');
    clearBanner('keys');
  }
  if (recoveryCodeBroken) showBanner('recovery', RECOVERY_CODE_BROKEN);
  else clearBanner('recovery');
  // At the next lock, not at an unlock: what was lost to a lock is said after that lock, and must stay.
  // In class view they have not been seen yet.
  if (state === 'locked' && !mayBeOnProjector()) {
    clearBanner('practice');
    clearBanner('autosave');
    clearBanner('keys-backups');
  }
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** All banners, or `only` the ones with these ids. */
export function Banners({ only }: { only?: string[] }) {
  const all = useSyncExternalStore(subscribe, () => banners);
  const shown = only ? all.filter(({ id }) => only.includes(id)) : all;
  // The empty element stays, so that a screen reader announces what is put in it.
  return (
    <div className="banners" role="status">
      {shown.map(({ id, text, practice }) => (
        <Fragment key={id}>
          <p>{text}</p>
          {practice && <PracticeNote />}
        </Fragment>
      ))}
    </div>
  );
}
