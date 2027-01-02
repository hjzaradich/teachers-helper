import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** Smaller than this cannot be read, so then it scrolls and long words break. */
const LEAST_PIXELS = 12;

const holdsAll = (box: HTMLElement) => box.scrollHeight <= box.clientHeight && box.scrollWidth <= box.clientWidth;

/**
 * Fills its place with type as large as fits, so that names can be read from the back of the room and
 * none is cut off. What is in it has sizes in em. Each element with `data-fit` must hold its own text.
 */
export function Fit({ most, className, children }: { /** In pixels for each 100 of height. */ most: number; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // After every render, because what is in it has changed.
  useLayoutEffect(() => {
    const own = box.current!;
    const fit = () => {
      const all = [own, ...own.querySelectorAll<HTMLElement>('[data-fit]')];
      const fits = (pixels: number) => {
        own.style.fontSize = `${pixels}px`;
        return all.every(holdsAll);
      };
      delete own.dataset.tight;
      let least = LEAST_PIXELS;
      let more = Math.max(least, Math.round((own.clientHeight * most) / 100));
      if (fits(more)) return;
      while (more - least > 1) {
        const middle = Math.floor((least + more) / 2);
        if (fits(middle)) least = middle;
        else more = middle;
      }
      if (!fits(least)) own.dataset.tight = '';
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(own);
    return () => watcher.disconnect();
  });
  return (
    <div ref={box} className={`class-view-fit ${className ?? ''}`}>
      {children}
    </div>
  );
}
