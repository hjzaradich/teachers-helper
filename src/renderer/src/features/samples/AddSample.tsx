import type { ChangeEvent, RefObject } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { useFileDrop } from '../library/useFileDrop';
import { attach, useAdding } from './adding';

// Only a help in the system's box: what a file is, its first bytes say.
const ENDINGS = '.png,.jpg,.jpeg,.heic,.heif,.pdf';

interface AddSampleProps {
  studentId: string;
  /** The button, for the focus after something has gone. */
  button: RefObject<HTMLInputElement | null>;
}

/** Takes files that are chosen, or dropped anywhere on the page, and says how it went. */
export function AddSample({ studentId, button }: AddSampleProps) {
  const { left, added, problems } = useAdding(studentId);
  const isOver =
    useFileDrop((files) => {
      attach(studentId, files);
      // This is below the timeline, and she can drop them far above it.
      button.current?.scrollIntoView({ block: 'center' });
    }) !== null;
  const choose = ({ currentTarget: input }: ChangeEvent<HTMLInputElement>) => {
    const files = [...(input.files ?? [])];
    input.value = ''; // so that the same file can be chosen again
    attach(studentId, files);
  };

  return (
    <>
      {/* Looks like a button, and is the system's own way to choose files. */}
      <label className="samples-attach">
        Attach work sample
        <input type="file" multiple accept={ENDINGS} ref={button} onChange={choose} />
      </label>
      <p className="help">
        Or drop pictures or PDFs anywhere on this page. The original file stays where it is.
      </p>
      <p className="samples-status" role="status">
        {left > 0 ? `Attaching ${filesText(left)}…` : added > 0 && `${filesText(added)} attached.`}
      </p>
      {problems.map((problem, index) => (
        <ErrorText key={index} text={problem} />
      ))}
      {isOver && (
        <div className="samples-drop">
          <p>Drop to attach to this student</p>
        </div>
      )}
    </>
  );
}

const filesText = (count: number) => (count === 1 ? '1 file' : `${count} files`);
