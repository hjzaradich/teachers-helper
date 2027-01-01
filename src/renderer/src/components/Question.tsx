import { useEffect, useId, useRef } from 'react';
import { onEscape } from '../on-escape';

interface QuestionProps {
  text: string;
  yes: string;
  no: string;
  onYes(): void;
  /** Also on Escape. The caller puts the focus back. */
  onNo(): void;
}

/** Asks in the page before something is lost. Focus starts on the answer that loses nothing. */
export function Question({ text, yes, no, onYes, onNo }: QuestionProps) {
  const safeAnswer = useRef<HTMLButtonElement>(null);
  const textId = useId();
  useEffect(() => safeAnswer.current?.focus(), []);

  return (
    <div
      className="question"
      role="alertdialog"
      aria-labelledby={textId}
      onKeyDown={onEscape(onNo)}
    >
      <p id={textId}>{text}</p>
      <div className="actions">
        <button type="button" onClick={onYes}>
          {yes}
        </button>
        <button type="button" className="primary" ref={safeAnswer} onClick={onNo}>
          {no}
        </button>
      </div>
    </div>
  );
}
