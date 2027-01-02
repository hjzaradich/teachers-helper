import { invoke } from '../../api';

// Long enough that the window does not jump while she types a line.
const SHRINK_AFTER_MS = 500;

let sent = 0;
let shrinking: number | undefined;

const neededHeight = () => Math.ceil(document.querySelector('main')?.getBoundingClientRect().height ?? 0);

function send(height: number) {
  if (height === sent || height === 0) return;
  sent = height;
  // The page can be read at any height, so a failure is not worth a word. The main process logs it.
  invoke('capture:fit', { height }).catch(() => {});
}

/** Makes the window as high as what is in it: higher at once, lower once this has not been called for a moment. */
export function fitWindow(): void {
  window.clearTimeout(shrinking);
  if (neededHeight() >= sent) send(neededHeight());
  else shrinking = window.setTimeout(() => send(neededHeight()), SHRINK_AFTER_MS);
}
