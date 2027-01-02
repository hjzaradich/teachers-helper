import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { CaptureReading, CaptureStudent } from '../../../../shared/capture/read';
import type { IpcInvoke } from '../../../../shared/ipc-contract';
import type { Tag } from '../../../../shared/people/types';
import { UNDO_MS } from '../../../../shared/people/undo';
import { invoke, messageOf, on } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { PracticeNote } from '../../components/PracticeNote';

type Reading = CaptureReading<Tag>;
type SaveInput = IpcInvoke['capture:save'][0];

/** What is said about the last line: that it was saved, with its Undo, or that it was undone. */
interface Done {
  text: string;
  line: string;
  /** Null once undone. */
  undoId: string | null;
  practice: boolean;
}

const NO_STUDENT = 'No student found. Enter saves this as a task.';
// Long enough that a screen reader is not interrupted at every letter.
const SAY_AFTER_MS = 600;
// What can change who a line is about, or which tag it has.
const READ_FROM = ['student', 'class', 'enrolment', 'tag'];

const fullName = (student: CaptureStudent) => `${student.name}, ${student.className}`;

/** The student a line goes to. Null while there is none, or she has still to choose. */
function studentOf({ who }: Reading, pickedId: string | null): CaptureStudent | null {
  if (who.kind === 'one') return who.student;
  if (who.kind === 'none') return null;
  return who.options.find(({ id }) => id === pickedId) ?? null;
}

const kindOf = ({ contact, tag }: Reading) => (contact ? 'Family contact' : tag?.name);

/** What a screen reader says about a reading. Her own words are left out, as she has just typed them. */
function inWords(reading: Reading): string {
  const { who } = reading;
  if (who.kind === 'none') return NO_STUDENT;
  const kind = kindOf(reading);
  if (who.kind === 'one') return `For ${fullName(who.student)}.${kind ? ` ${kind}.` : ''}`;
  return ['Choose a student.', ...who.options.map((student, i) => `${i + 1}: ${fullName(student)}.`)].join(' ');
}

export function CaptureBox({ suggestDictation }: { suggestDictation: boolean }) {
  const [line, setLine] = useState('');
  const [answer, setAnswer] = useState<{ line: string; reading: Reading } | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);

  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  // The newest of each, for work that began before the page was drawn with them.
  const typed = useRef('');
  const picked = useRef<string | null>(null);
  const asked = useRef<Promise<Reading> | null>(null);
  /** What is being saved or undone. It says whether that worked. */
  const work = useRef<Promise<boolean> | null>(null);
  /** False once she has typed after a save: the box then stays open. */
  const mayClose = useRef(false);

  const pick = (id: string | null) => {
    picked.current = id;
    setPickedId(id);
  };

  /** Asks what the line means. Only the answer to the newest question counts. */
  const read = (text: string) => {
    if (!text.trim()) {
      asked.current = null;
      setAnswer(null);
      pick(null);
      return;
    }
    const reading = invoke('capture:read', { line: text });
    asked.current = reading;
    reading.then(
      (found) => {
        if (asked.current !== reading) return;
        setAnswer({ line: text, reading: found });
        // Someone picked for what the line said before must not come back when it is asked again.
        if (found.who.kind !== 'choose' || !studentOf(found, picked.current)) pick(null);
      },
      (thrown) => {
        if (asked.current === reading) setError(messageOf(thrown));
      },
    );
  };

  const change = (text: string) => {
    typed.current = text;
    mayClose.current = false;
    setLine(text);
    setError(null);
    read(text);
  };

  // At every render, so that it always reads the line as it is now.
  useEffect(() =>
    on('data:changed', ({ tables }) => {
      if (tables.some((table) => READ_FROM.includes(table))) read(typed.current);
    }),
  );

  /** One thing at a time, so that a double Enter does nothing more. */
  const run = (step: () => Promise<void>) => {
    if (work.current) return;
    setError(null);
    work.current = step()
      .then(
        () => true,
        (thrown) => {
          setError(messageOf(thrown));
          return false;
        },
      )
      .finally(() => (work.current = null));
  };

  const save = async (input: SaveInput, from: string, student: CaptureStudent | null) => {
    const { undoId, savedFor } = await invoke('capture:save', input);
    setDone({
      text: savedFor ? `Saved for ${savedFor}` : 'Saved as a task',
      line: from,
      undoId,
      practice: student?.practice ?? false,
    });
    // What she typed while it was being saved is the next line.
    const now = typed.current;
    pick(null);
    change(now.startsWith(from) ? now.slice(from.length) : now);
    mayClose.current = !typed.current;
  };

  const saveAsTask = async () => {
    const from = typed.current;
    if (from.trim()) await save({ as: 'task', text: from }, from, null);
  };

  const saveAsRead = async () => {
    const from = typed.current;
    if (!asked.current) return;
    const reading = await asked.current;
    if (reading.who.kind === 'none') return save({ as: 'task', text: from }, from, null);
    const student = studentOf(reading, picked.current);
    if (!student) return; // she has still to choose
    if (!reading.text.trim()) throw new Error('Type the note after the name.');
    const { text, tag, contact } = reading;
    const input = { as: contact ? 'contact' : 'note', studentId: student.id, tagId: tag?.id ?? null, text } as const;
    await save(input, from, student);
  };

  const undo = () => {
    if (!done?.undoId) return;
    const { undoId, line: from } = done;
    run(async () => {
      setDone(null);
      mayClose.current = false;
      field.current?.focus(); // the button is about to go
      await invoke('capture:undo', { undoId });
      // Back in the field, to be put right, unless she is typing the next one.
      if (!typed.current) change(from);
      setDone({ text: 'Undone', line: from, undoId: null, practice: false });
    });
  };

  const close = async () => {
    // A line that could not be saved is not thrown away unseen.
    if (work.current && !(await work.current)) return;
    change('');
    setDone(null);
    await invoke('capture:close', undefined);
  };

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => {
      setDone(null);
      if (mayClose.current) void invoke('capture:close', undefined);
    }, UNDO_MS);
    return () => clearTimeout(timer);
  }, [done]);

  const reading = answer?.reading;
  const options = reading?.who.kind === 'choose' ? reading.who.options : [];
  const student = reading ? studentOf(reading, pickedId) : null;

  const onKeyDown = (event: KeyboardEvent) => {
    // Enter and Escape then belong to the input method.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { key, code, altKey, shiftKey } = event;
    const command = event.metaKey || event.ctrlKey;
    const does = (action: () => void) => {
      event.preventDefault();
      action();
    };

    if (key === 'Escape') return does(() => void close());
    // By the key and not by what it types: ⌥1 is ¡ and ⌥T is † on a Mac.
    if (altKey && !command && !shiftKey) {
      const number = /^(?:Digit|Numpad)([1-3])$/.exec(code);
      if (number) return does(() => options[Number(number[1]) - 1] && pick(options[Number(number[1]) - 1]!.id));
      if (code === 'KeyT') return does(() => run(saveAsTask));
    }
    if (event.target !== field.current) return; // Enter on Undo presses it
    if (command && !altKey && !shiftKey && key.toLowerCase() === 'z' && !line && done?.undoId) return does(undo);
    if (command || altKey || shiftKey) return;
    if (key === 'Enter') return does(() => event.repeat || run(saveAsRead));
    if (options.length && (key === 'ArrowDown' || key === 'ArrowUp')) {
      const at = options.findIndex(({ id }) => id === pickedId);
      const last = options.length - 1;
      const next = key === 'ArrowDown' ? (at === last ? 0 : at + 1) : at <= 0 ? last : at - 1;
      return does(() => pick(options[next]!.id));
    }
  };

  const practice = done?.practice || student?.practice || options.some((option) => option.practice);
  return (
    <div onKeyDown={onKeyDown}>
      <h1 className="capture-sr">Quick capture</h1>
      <Field
        label="Student, tag, note"
        type="text"
        ref={field}
        value={line}
        onChange={change}
        role="combobox"
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={options.length && student ? `${listId}-${student.id}` : undefined}
        autoFocus
      />
      {/* The answer to the line before stays for a moment, or the box would flicker at every letter. */}
      <div className={answer && answer.line !== line ? 'capture-old' : undefined}>
        <ul id={listId} role="listbox" aria-label="Students" className="capture-options" hidden={!options.length}>
          {options.map((option, i) => (
            <li
              key={option.id}
              id={`${listId}-${option.id}`}
              role="option"
              aria-selected={option === student}
              onMouseDown={(event) => event.preventDefault()} // the field keeps the focus
              onClick={() => pick(option.id)}
            >
              <kbd>{i + 1}</kbd>
              {fullName(option)}
            </li>
          ))}
        </ul>
        {reading && <WillSave reading={reading} student={student} />}
      </div>
      <ErrorText text={error} />
      <div className="capture-done">
        <p role="status" data-testid="saved">
          {done?.text}
        </p>
        {done?.undoId && (
          <button type="button" onClick={undo}>
            Undo
          </button>
        )}
      </div>
      {practice && <PracticeNote />}
      {suggestDictation && <p className="help">Press the microphone key to speak.</p>}
      <Said text={reading ? inWords(reading) : ''} />
    </div>
  );
}

function WillSave({ reading, student }: { reading: Reading; student: CaptureStudent | null }) {
  if (reading.who.kind === 'none') return <p>{NO_STUDENT}</p>;
  const rest = [kindOf(reading), reading.text].filter(Boolean).map((part) => ` · ${part}`);
  return (
    <>
      <p className="capture-line" data-testid="will-save">
        <strong>{student ? fullName(student) : 'Choose a student'}</strong>
        {rest}
      </p>
      <p className="help">{student ? '' : '⌥1 to ⌥3 or the arrows choose. '}⌥T saves the line as a task.</p>
    </>
  );
}

/** Read out, and not shown, once it has stayed the same for a moment. */
function Said({ text }: { text: string }) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSaid(text), SAY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <p role="status" className="capture-sr" data-testid="said">
      {said}
    </p>
  );
}
