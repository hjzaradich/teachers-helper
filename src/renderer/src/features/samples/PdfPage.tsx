import { useEffect, useRef, useState } from 'react';
import { drawPdfPage } from '../../sample-image';
import { inTurn } from './in-turn';
import type { PageSize } from './pdf-sizes';

/** No page is drawn with more points than this. A poster at its actual size would take hundreds of megabytes. */
const MOST_POINTS = 16_000_000;

const draw = inTurn();

interface PdfPageProps {
  bytes: Uint8Array;
  number: number;
  of: number;
  /** As it is shown, in the pixels of a style. */
  size: PageSize;
  /** How many points of the screen make one such pixel. */
  density: number;
}

/** One page, drawn while it is in view or near it. Before and after that, an empty sheet of the same size. */
export function PdfPage({ bytes, number, of, size: { width, height }, density }: PdfPageProps) {
  const sheet = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const page = sheet.current!;
    const observer = new IntersectionObserver((entries) => setNear(entries.at(-1)!.isIntersecting), {
      root: page.closest('.samples-viewer-body'),
      rootMargin: '50% 0px',
    });
    observer.observe(page);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) {
      sheet.current!.replaceChildren();
      return;
    }
    let gone = false;
    const points = width * Math.min(density, Math.sqrt(MOST_POINTS / (width * height)));
    draw(
      () => !gone,
      async () => {
        // A new one each time, so that the old one is there, if not sharp, until this one is ready.
        const canvas = document.createElement('canvas');
        await drawPdfPage(bytes, number, canvas, Math.round(points));
        if (gone) return;
        sheet.current!.replaceChildren(canvas);
        setFailed(false);
      },
    ).catch(() => {
      if (!gone) setFailed(true);
    });
    return () => {
      gone = true;
    };
  }, [bytes, number, near, width, height, density]);

  return (
    <div className="samples-page" style={{ width, height }}>
      <div ref={sheet} role="img" aria-label={`Page ${number} of ${of}`} />
      {failed && <p>This page could not be shown.</p>}
    </div>
  );
}
