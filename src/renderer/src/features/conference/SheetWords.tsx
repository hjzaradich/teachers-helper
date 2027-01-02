// The strengths and the goal: what she writes on a sheet.
import { useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { SHEET_LIMITS, type SheetLine } from '../../../../shared/conference/draft';
import { Question } from '../../components/Question';

interface LineFieldProps {
  label: string;
  line: SheetLine;
  limit: number;
  /** The label is the heading of a part of the sheet. */
  isPart?: boolean;
  onChange(text: string): void;
}

// A line is one paragraph on paper, so it is one here.
const noNewLine = (event: KeyboardEvent) => {
  // While a word is being put together, as in Japanese, Enter is what ends it.
  if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
};
const pasteOnOneLine = (event: ClipboardEvent) => {
  const text = event.clipboardData.getData('text/plain');
  if (!/[\r\n]/.test(text)) return;
  event.preventDefault();
  // As if typed: at the cursor, within the limit, and to be undone with the keyboard.
  document.execCommand('insertText', false, text.trimEnd().replace(/\s*[\r\n]\s*/g, ' '));
};

/** Where a line came from is for her only, and is not printed. */
function LineField({ label, line: { text, sources }, limit, isPart = false, onChange }: LineFieldProps) {
  const id = useId();
  const name = <label htmlFor={id}>{label}</label>;
  return (
    <div className="conf-line">
      {isPart ? <h2>{name}</h2> : name}
      <textarea
        id={id}
        rows={2}
        maxLength={limit}
        value={text}
        aria-describedby={sources.length > 0 ? `${id}-from` : undefined}
        onKeyDown={noNewLine}
        onPaste={pasteOnOneLine}
        // For what comes in otherwise, such as text that is dropped.
        onChange={(event) => onChange(event.target.value.replace(/\n/g, ' '))}
      />
      {sources.length > 0 && (
        <p className="help" id={`${id}-from`}>
          From: {sources.join('; ')}
        </p>
      )}
    </div>
  );
}

export function Strengths({ lines, onChange }: { lines: SheetLine[]; onChange(next: SheetLine[]): void }) {
  const [removing, setRemoving] = useState<number | null>(null);
  const section = useRef<HTMLElement>(null);
  const isFull = lines.length >= SHEET_LIMITS.strengths;

  /** Once the list is as it will be. Without a line to go to, on the button that adds one. */
  const focusLine = (at: number) =>
    requestAnimationFrame(() => {
      const fields = section.current?.querySelectorAll('textarea');
      (fields?.[at] ?? section.current?.querySelector<HTMLElement>('.conf-add'))?.focus();
    });
  const moveUp = (at: number) => {
    setRemoving(null); // or the question would be about another line
    onChange(lines.map((line, i) => (i === at - 1 ? lines[at]! : i === at ? lines[at - 1]! : line)));
    focusLine(at - 1);
  };
  const remove = (at: number) => {
    setRemoving(null);
    onChange(lines.filter((_, i) => i !== at));
    focusLine(Math.min(at, lines.length - 2));
  };

  return (
    <section ref={section}>
      <h2>Strengths</h2>
      <p className="help">
        Up to {SHEET_LIMITS.strengths}, of {SHEET_LIMITS.strength} characters each. Where a line came from is not printed.
      </p>
      {/* A line has no name of its own, and nothing but its text, so its place will do as a key. */}
      {lines.map((line, i) => (
        <div key={i} className="conf-strength">
          <LineField
            label={`Strength ${i + 1}`}
            line={line}
            limit={SHEET_LIMITS.strength}
            onChange={(text) => onChange(lines.map((each, at) => (at === i ? { ...each, text } : each)))}
          />
          <div className="conf-buttons">
            {i > 0 && (
              <button type="button" aria-label={`Move strength ${i + 1} up`} onClick={() => moveUp(i)}>
                Move up
              </button>
            )}
            <button
              type="button"
              aria-label={`Remove strength ${i + 1}`}
              onClick={() => (line.text.trim() ? setRemoving(i) : remove(i))}
            >
              Remove
            </button>
          </div>
          {removing === i && (
            <Question
              text="Remove this strength from the sheet? The note or comment it came from stays."
              yes="Remove"
              no="Keep it"
              onYes={() => remove(i)}
              onNo={() => {
                setRemoving(null);
                focusLine(i);
              }}
            />
          )}
        </div>
      ))}
      {!isFull && (
        <button
          type="button"
          className="conf-add"
          onClick={() => {
            onChange([...lines, { text: '', sources: [] }]);
            focusLine(lines.length);
          }}
        >
          Add a strength
        </button>
      )}
    </section>
  );
}

export function Goal({ goal, onChange }: { goal: SheetLine | null; onChange(next: SheetLine | null): void }) {
  const sources = goal?.sources ?? [];
  return (
    <section>
      <LineField
        isPart
        label="Next goal"
        line={goal ?? { text: '', sources }}
        limit={SHEET_LIMITS.goal}
        onChange={(text) => onChange(text || sources.length > 0 ? { text, sources } : null)}
      />
    </section>
  );
}
