// For what would move the screen when a field is left, while the pointer is still on its way to a click.
import { useCallback, useEffect, useRef } from 'react';

/** Runs a step at once, or if the pointer is down, after the click that it ends in. */
export function useAfterPointer(): (step: () => void) => void {
  const down = useRef(false);
  useEffect(() => {
    const press = () => (down.current = true);
    const release = () => (down.current = false);
    // Caught first, so that this is known before the focus moves.
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('pointerup', release, true);
      document.removeEventListener('pointercancel', release, true);
    };
  }, []);

  return useCallback((step) => {
    if (!down.current) return step();
    // The click follows the pointerup at once, before anything that is set to run later.
    const later = () => {
      window.removeEventListener('pointerup', later);
      window.removeEventListener('pointercancel', later);
      window.setTimeout(step);
    };
    window.addEventListener('pointerup', later);
    window.addEventListener('pointercancel', later);
  }, []);
}
