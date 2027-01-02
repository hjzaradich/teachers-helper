import { useState, type ComponentProps } from 'react';
import { TextArea, TextField } from '../labs/fields';
import { linesOf, onOneLine, withLines } from './any-content';

// The lab editor's fields. Their `path` is for showing what kept a lab from being saved. A plan is saved as she
// types, and says in one place what it needs.

export const ShortText = (props: Omit<ComponentProps<typeof TextField>, 'path'>) => <TextField {...props} path="" />;

/** Grows with what is in it. */
export const LongText = (props: Omit<ComponentProps<typeof TextArea>, 'path'>) => <TextArea {...props} path="" />;

/** For a list of short texts. Keeps the empty line she has just begun, which is not yet one of them. */
export function LinesField({ label, lines, onChange }: { label: string; lines: string[]; onChange(next: string[]): void }) {
  const [typed, setTyped] = useState('');
  const saved = lines.map(onOneLine).join('\n');
  return (
    <LongText
      label={label}
      value={linesOf(typed).join('\n') === saved ? typed : saved}
      onChange={(text) => {
        setTyped(text);
        onChange(withLines(lines, text));
      }}
    />
  );
}

/** A text to be read, with its name in front. Nothing if it is empty. */
export function Written({ label, text }: { label: string; text: string }) {
  return (
    text && (
      <p className="plan-written">
        <strong>{label}:</strong> {text}
      </p>
    )
  );
}
