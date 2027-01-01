import type { MouseEvent } from 'react';

/**
 * For the `onClick` of a button that gives way to another one. The second click of a double-click would land on that
 * one, so it does nothing. A press of a key has no such count, and always works.
 */
export const oneClick = (act: () => unknown) => (event: MouseEvent) => {
  if (event.detail <= 1) void act();
};
