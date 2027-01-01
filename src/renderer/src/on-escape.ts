import type { KeyboardEvent } from 'react';

/** For the `onKeyDown` of a form or question: Escape does what its Cancel does. */
export const onEscape = (close: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
  event.preventDefault();
  close();
};
