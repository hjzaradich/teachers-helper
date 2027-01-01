import { useSyncExternalStore } from 'react';
import { on } from '../api';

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

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function Banners() {
  const shown = useSyncExternalStore(subscribe, () => banners);
  // The empty element stays, so that a screen reader announces what is put in it.
  return (
    <div className="banners" role="status">
      {shown.map(({ id, text }) => (
        <p key={id}>{text}</p>
      ))}
    </div>
  );
}
