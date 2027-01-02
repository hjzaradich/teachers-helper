import { useEffect, useId, useRef, useState } from 'react';
import type { Sample } from '../../../../shared/contract/samples';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAutoSave } from '../../hooks/useAutoSave';
import { thumbOf } from './sample-thumb';

export interface AssignmentOption {
  id: string;
  label: string;
}

interface SampleCardProps {
  sample: Sample;
  /** Undefined until they are known. */
  assignments: AssignmentOption[] | undefined;
  onOpen(): void;
  onDelete(): void;
}

/** The id of the button that opens a sample, which gets the focus back when the viewer closes. */
export const openButtonId = (sampleId: string) => `samples-open-${sampleId}`;

/** One sample. Its title and assignment are saved as she changes them. */
export function SampleCard({ sample, assignments, onOpen, onDelete }: SampleCardProps) {
  const { id, title, assignmentId } = sample;
  const [asking, setAsking] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const selectId = useId();
  /** The newest title that could be saved. */
  const lastTitle = useRef(title);
  // Both as one text, so that they are saved together and in order.
  const field = useAutoSave({
    value: JSON.stringify({ title, assignmentId }),
    save: async (json) => {
      const next = JSON.parse(json) as typeof typed;
      if (next.title.trim()) lastTitle.current = next.title;
      // Without a title it is refused, but the assignment is not to be lost with it.
      else await invoke('samples:update', { id, title: lastTitle.current, assignmentId: next.assignmentId });
      await invoke('samples:update', { id, ...next });
    },
  });
  const typed = JSON.parse(field.text) as Pick<Sample, 'title' | 'assignmentId'>;
  const change = (next: Partial<typeof typed>) => field.setText(JSON.stringify({ ...typed, ...next }));

  return (
    <li className="samples-card" role="group" aria-label={title}>
      <Thumb sample={sample} onOpen={onOpen} />
      <div className="samples-about">
        <Field
          label="Title"
          type="text"
          maxLength={200}
          value={typed.title}
          onChange={(text) => change({ title: text })}
        />
        <div className="field">
          <label htmlFor={selectId}>Assignment</label>
          {/* Made anew once the options are there, so that the chosen one shows. */}
          <select
            key={String(!!assignments)}
            id={selectId}
            value={typed.assignmentId ?? ''}
            onChange={(event) => change({ assignmentId: event.target.value || null })}
          >
            <option value="">None</option>
            {assignments?.map(({ id: optionId, label }) => (
              <option key={optionId} value={optionId}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <ErrorText text={field.error} />
        <button type="button" ref={deleteButton} onClick={() => setAsking(true)}>
          Delete
        </button>
      </div>
      {asking && (
        <Question
          text={`Delete “${title}”? You cannot get it back. The original file stays where it is, and backups made before now still hold this copy.`}
          yes="Delete work sample"
          no="Keep it"
          onYes={() => {
            setAsking(false);
            onDelete();
          }}
          onNo={() => {
            setAsking(false);
            deleteButton.current?.focus();
          }}
        />
      )}
    </li>
  );
}

function Thumb({ sample: { id, type, title }, onOpen }: { sample: Sample; onOpen(): void }) {
  const [shown, setShown] = useState<{ url: string } | 'failed' | null>(null);
  const problemId = useId();

  useEffect(() => {
    let gone = false;
    let url: string | undefined;
    thumbOf({ id, type }).then(
      (jpeg) => {
        if (gone) return;
        url = URL.createObjectURL(new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }));
        setShown({ url });
      },
      () => {
        if (!gone) setShown('failed');
      },
    );
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, type]);

  return (
    <button
      type="button"
      id={openButtonId(id)}
      className="samples-thumb"
      aria-label={`Open “${title}”`}
      aria-describedby={shown === 'failed' ? problemId : undefined}
      onClick={onOpen}
    >
      {shown === 'failed' && <span id={problemId}>This work sample could not be opened.</span>}
      {/* Not to be dragged: that would put a readable copy on the desktop, or attach it once more. */}
      {shown && shown !== 'failed' && <img src={shown.url} alt={title} draggable={false} />}
    </button>
  );
}
