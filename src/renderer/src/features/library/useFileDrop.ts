import { useEffect, useRef, useState } from 'react';

const holdsFiles = ({ dataTransfer }: DragEvent): boolean =>
  dataTransfer?.types.includes('Files') ?? false;

/** What is under the files. Not always an element: it can be the text in one. */
const under = ({ target }: DragEvent): Element =>
  target instanceof Element ? target : ((target as Node).parentElement ?? document.documentElement);

/**
 * Takes files that are dropped anywhere on the window, and says on what. Returns what some are held over now, or
 * null if none are.
 */
export function useFileDrop(onFiles: (files: File[], on: Element) => void): Element | null {
  const [over, setOver] = useState<Element | null>(null);
  const take = useRef(onFiles);
  useEffect(() => void (take.current = onFiles));

  useEffect(() => {
    const hold = (event: DragEvent) => {
      if (!holdsFiles(event)) return;
      event.preventDefault(); // without this, nothing can be dropped
      event.dataTransfer!.dropEffect = 'copy';
      setOver(under(event));
    };
    const leave = (event: DragEvent) => {
      // From one thing on the page to the next, there is always a next one.
      if (event.relatedTarget === null) setOver(null);
    };
    const drop = (event: DragEvent) => {
      setOver(null);
      if (!holdsFiles(event)) return;
      event.preventDefault();
      take.current([...event.dataTransfer!.files], under(event));
    };
    window.addEventListener('dragenter', hold);
    window.addEventListener('dragover', hold);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', hold);
      window.removeEventListener('dragover', hold);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  return over;
}
