// Printing approved sheets, one or many.
import { useId, useState } from 'react';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { savedText } from '../../saved-text';
import { thumbOf } from '../samples/sample-thumb';

interface Props {
  studentIds: string[];
  labels: { print: string; save: string };
  /** Why there is nothing to print yet. The main process checks the approval again. */
  notYet: string | null;
}

export function SheetOutput({ studentIds, labels, notYet }: Props) {
  const [status, setStatus] = useState('');
  const { error, run } = useAction();
  const why = useId();

  const output = (to: 'printer' | 'file') =>
    void run(async () => {
      try {
        // Slow only the first time, for samples that have no thumbnail yet.
        for (const [i, studentId] of studentIds.entries()) {
          setStatus(studentIds.length === 1 ? 'Getting it ready…' : `Getting it ready: ${i + 1} of ${studentIds.length}…`);
          await makeThumbs(studentId);
        }
        const { savedAs } = await invoke('conference:print', { studentIds, to });
        setStatus(savedAs === null ? '' : savedText(savedAs));
      } catch (thrown) {
        setStatus('');
        throw thrown;
      }
    });
  const button = (text: string, to: 'printer' | 'file') => (
    <button
      type="button"
      disabled={notYet !== null}
      aria-describedby={notYet === null ? undefined : why}
      onClick={() => output(to)}
    >
      {text}
    </button>
  );

  return (
    <div>
      <div className="conf-buttons">
        {button(labels.print, 'printer')}
        {button(labels.save, 'file')}
      </div>
      {notYet !== null && (
        <p className="help" id={why}>
          {notYet}
        </p>
      )}
      <p className="help" role="status">
        {status}
      </p>
      <ErrorText text={error} />
    </div>
  );
}

/** Only this window can make the picture of a sample that has none yet. Without one, its caption is printed. */
async function makeThumbs(studentId: string): Promise<void> {
  const chosen = (await invoke('conference:get', { studentId }))?.content.sampleIds ?? [];
  if (chosen.length === 0) return;
  for (const sample of await invoke('samples:list', { studentId })) {
    if (chosen.includes(sample.id)) await thumbOf(sample).catch(() => {});
  }
}
