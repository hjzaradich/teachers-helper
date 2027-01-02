import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { Sample } from '../../../../shared/contract/samples';
import { invoke } from '../../api';
import { PracticeNote } from '../../components/PracticeNote';
import { inTurn } from './in-turn';
import { PdfPage } from './PdfPage';
import { pdfSizes, type PageSize } from './pdf-sizes';

interface SampleViewerProps {
  /** All of the student's, in the order of the arrows. */
  samples: Sample[];
  /** The one that is shown. */
  sample: Sample;
  /** The student is made up. */
  practice: boolean;
  onShow(id: string): void;
  onClose(): void;
}

// A file that is dropped while she looks at a sample would be attached out of her sight.
const keepOut = (event: DragEvent) => event.stopPropagation();

/** Shows the samples of a student over the page, one at a time. It is open for as long as it is on the page. */
export function SampleViewer({ samples, sample, practice, onShow, onClose }: SampleViewerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [fit, setFit] = useState(true);
  const at = samples.indexOf(sample);

  useEffect(() => {
    const box = dialog.current!;
    const opens = !box.open;
    if (opens) box.showModal();
    // To the sample, where the keys for scrolling work at once. Later on it stays on the button she uses.
    if (opens || !box.contains(document.activeElement)) box.querySelector<HTMLElement>('.samples-viewer-body')?.focus();
  }, [sample.id]);

  const step = (by: number) => {
    const next = samples[at + by];
    if (next) onShow(next.id);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault(); // or a wide one would be scrolled as well
    step(event.key === 'ArrowLeft' ? -1 : 1);
  };

  return (
    <dialog
      className="samples-viewer"
      aria-label={sample.title}
      ref={dialog}
      onClose={onClose}
      onKeyDown={onKeyDown}
      onDragEnter={keepOut}
      onDragOver={keepOut}
      onDrop={keepOut}
    >
      <header>
        <div aria-live="polite">
          <h2>{sample.title}</h2>
          <p>
            {at + 1} of {samples.length}
          </p>
        </div>
        {/* Not "disabled" at the ends, which would take the focus, and the arrow keys with it. */}
        <button type="button" aria-disabled={at === 0} onClick={() => step(-1)}>
          ← Previous
        </button>
        <button type="button" aria-disabled={at === samples.length - 1} onClick={() => step(1)}>
          Next →
        </button>
        <button type="button" onClick={() => setFit(!fit)}>
          {fit ? 'Actual size' : 'Fit to width'}
        </button>
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </header>
      {practice && <PracticeNote />}
      {/* Made anew for each sample, so that nothing of the last one can show under this one's title. */}
      <SampleBody key={sample.id} sample={sample} fit={fit} />
    </dialog>
  );
}

type Shown = { url: string } | { bytes: Uint8Array; sizes: PageSize[] };

const load = inTurn();

function SampleBody({ sample: { id, type, title }, fit }: { sample: Sample; fit: boolean }) {
  const [shown, setShown] = useState<Shown | 'failed' | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ width: 0, density: 1 });
  /** How far down she is, as a part of the whole height. */
  const place = useRef(0);

  useEffect(() => {
    let gone = false;
    let url: string | undefined;
    load(
      () => !gone,
      async () => {
        const bytes = await invoke('samples:bytes', { id });
        if (gone) return;
        if (type === 'application/pdf') {
          const sizes = await pdfSizes(bytes);
          if (!gone) setShown({ bytes, sizes });
        } else {
          url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
          setShown({ url });
        }
      },
    ).catch(() => {
      if (!gone) setShown('failed');
    });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, type]);

  useEffect(() => {
    // The points of the screen, which also change when the window goes to another screen.
    const observer = new ResizeObserver(([entry]) =>
      setSpace({ width: entry.contentRect.width, density: devicePixelRatio }),
    );
    observer.observe(body.current!, { box: 'device-pixel-content-box' });
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    body.current!.scrollTop = place.current * body.current!.scrollHeight;
  }, [fit, space.width]);

  return (
    <div
      className="samples-viewer-body"
      tabIndex={0}
      role="group"
      aria-label="Work sample"
      ref={body}
      onScroll={({ currentTarget: { scrollTop, scrollHeight } }) => (place.current = scrollTop / scrollHeight)}
    >
      {shown === null && <p>Opening…</p>}
      {shown === 'failed' && <p>This work sample could not be opened.</p>}
      {shown && shown !== 'failed' && 'url' in shown && (
        <img
          className={fit ? 'samples-fit' : undefined}
          src={shown.url}
          alt={title}
          // To drag it out would leave a readable copy.
          draggable={false}
          onError={() => setShown('failed')}
        />
      )}
      {shown &&
        shown !== 'failed' &&
        'sizes' in shown &&
        space.width > 0 &&
        shown.sizes.map((size, index) => {
          const scale = fit ? space.width / size.width : 1;
          return (
            <PdfPage
              key={index}
              bytes={shown.bytes}
              number={index + 1}
              of={shown.sizes.length}
              size={{ width: size.width * scale, height: size.height * scale }}
              density={space.density}
            />
          );
        })}
    </div>
  );
}
