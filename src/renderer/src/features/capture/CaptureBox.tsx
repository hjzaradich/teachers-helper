import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { CaptureReading, CaptureStudent } from '../../../../shared/capture/read';
import type { IpcInvoke } from '../../../../shared/ipc-contract';
import { LEAVE_OUT } from '../../../../shared/people/leave-out';
import type { Tag } from '../../../../shared/people/types';
import { UNDO_MS } from '../../../../shared/people/undo';
import { invoke, messageOf, on } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { PracticeNote } from '../../components/PracticeNote';
import { fitWindow } from './fit';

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

const MORE_FIT = 'More students fit. Type more of the last name.';
const NO_STUDENT = 'No student found. Enter saves this as a task.';
// Long enough that a screen reader is not interrupted at every letter.
const SAY_AFTER_MS = 600;
// What can change who a line is about, or which tag it has.
const READ_FROM = ['student', 'class', 'enrolment', 'tag'];

const fullName = (student: CaptureStudent) => `${student.name}, ${student.className}`;

/** Whom she picked, and the part of the line that was taken for the name then. */
interface Pick {
  id: string;
  named: string;
}

type Outcome = 'done' | 'failed';

/** The student a line goes to. Null while there is none, or she has still to choose. */
function studentOf({ who }: Reading, picked: Pick | null): CaptureStudent | null {
  if (who.kind === 'one') return who.student;
  if (who.kind === 'none') return null;
  return who.options.find(({ id }) => id === picked?.id) ?? null;
}

const kindOf = ({ contact, tag }: Reading) => (contact ? 'Family contact' : tag?.name);

/** What a screen reader says about a reading. Her own words are left out, as she has just typed them. */
function inWords(reading: Reading): string {
  const { who } = reading;
  if (who.kind === 'none') return NO_STUDENT;
  const kind = kindOf(reading);
  if (who.kind === 'one') return `For ${fullName(who.student)}.${kind ? ` ${kind}.` : ''}`;
  const options = who.options.map((student, i) => `${i + 1}: ${fullName(student)}.`);
  return ['Choose a student.', ...options, ...(who.more ? [MORE_FIT] : [])].join(' ');
}

export function CaptureBox({ suggestDictation }: { suggestDictation: boolean }) {
  const [line, setLine] = useState('');
  const [answer, setAnswer] = useState<{ line: string; reading: Reading } | null>(null);
  const [shownPick, setShownPick] = useState<Pick | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);

  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  // The newest of each, for work that began before the page was drawn with them.
  const typed = useRef('');
  const picked = useRef<Pick | null>(null);
  /** Where the next change begins, if it is an ordinary edit. */
  const editedAt = useRef<number | null>(null);
  const asked = useRef<Promise<Reading> | null>(null);
  /** What is being saved or undone. */
  const work = useRef<Promise<Outcome> | null>(null);
  /** True after a save that came before the box had shown whose note it was, until she has had time to see it. */
  const unseen = useRef(false);
  const closing = useRef(false);
  /** False once she has typed after a save: the box then stays open. */
  const mayClose = useRef(false);

  const pick = (to: Pick | null) => {
    picked.current = to;
    setShownPick(to);
  };

  useEffect(() => {
    const input = field.current!;
    const notice = ({ inputType }: InputEvent) => {
      // These two can change any part of the line, wherever the cursor is.
      const anywhere = inputType.startsWith('history') || inputType === 'insertReplacementText';
      editedAt.current = anywhere ? null : input.selectionStart;
    };
    input.addEventListener('beforeinput', notice);
    return () => input.removeEventListener('beforeinput', notice);
  }, []);

  // The window is shown again: she starts in the field, and it must not close on her for what was saved before.
  useEffect(() => {
    const startAgain = () => {
      mayClose.current = false;
      field.current?.focus();
    };
    window.addEventListener('focus', startAgain);
    return () => window.removeEventListener('focus', startAgain);
  }, []);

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
        const stays = found.who.kind === 'choose' && studentOf(found, picked.current);
        if (!stays || found.named !== picked.current?.named) pick(null);
      },
      (thrown) => {
        if (asked.current === reading) setError(messageOf(thrown));
      },
    );
  };

  const change = (text: string) => {
    // A pick is for one line. It stays only while she edits after the name, and not if the line is
    // replaced, even by one that begins with the same name.
    const at = editedAt.current;
    editedAt.current = null;
    const named = picked.current?.named ?? '';
    if (at === null || at < named.length || !text.startsWith(named)) pick(null);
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
  const run = (step: () => Promise<Outcome>) => {
    if (work.current) return;
    setError(null);
    work.current = step()
      .catch((thrown): Outcome => {
        setError(messageOf(thrown));
        return 'failed';
      })
      .finally(() => (work.current = null));
  };

  const save = async (input: SaveInput, from: string, student: CaptureStudent | null) => {
    const { undoId, savedFor } = await invoke('capture:save', input);
    const aboutWhom = savedFor && ` about ${savedFor}`;
    setDone({
      text: input.as === 'task' ? `Saved as a task${aboutWhom}` : `Saved for ${savedFor}`,
      line: from,
      undoId,
      practice: student?.practice ?? false,
    });
    // What she typed while it was being saved is the next line.
    const now = typed.current;
    change(now.startsWith(from) ? now.slice(from.length) : now);
    mayClose.current = !typed.current;
  };

  const type = (text: string) => {
    unseen.current = false;
    change(text);
  };

  /** `seen` is whether the box shows already what the line means. */
  const saveLine = async (asTask: boolean, seen: boolean): Promise<Outcome> => {
    const from = typed.current;
    if (!asked.current) return 'done'; // nothing is typed
    const reading = await asked.current;
    const student = studentOf(reading, picked.current);
    if (asTask || reading.who.kind === 'none') {
      await save({ as: 'task', studentId: student?.id ?? null, text: from }, from, student);
      unseen.current = !seen;
      return 'done';
    }
    if (!student) return 'done'; // she has still to choose
    if (!reading.text.trim()) throw new Error('Type the note after the name.');
    const { text, tag, contact } = reading;
    const input = { as: contact ? 'contact' : 'note', studentId: student.id, tagId: tag?.id ?? null, text } as const;
    await save(input, from, student);
    unseen.current = !seen;
    return 'done';
  };

  const undo = () => {
    if (!done?.undoId) return;
    const { undoId, line: from } = done;
    run(async () => {
      setDone(null);
      unseen.current = false;
      mayClose.current = false;
      field.current?.focus(); // the button is about to go
      try {
        await invoke('capture:undo', { undoId });
      } catch (thrown) {
        setDone(done); // it may work the next time
        throw thrown;
      }
      // Back in the field, to be put right, unless she is typing the next one.
      if (!typed.current) change(from);
      setDone({ text: 'Undone', line: from, undoId: null, practice: false });
      return 'done';
    });
  };

  const close = async () => {
    if (closing.current) return; // still waiting for the save
    closing.current = true;
    const outcome = await work.current;
    closing.current = false;
    // A line that could not be saved is not thrown away unseen. Nor does a note go unseen to a student
    // she may not have meant: the first Escape then leaves the box up with its Undo.
    if (outcome === 'failed') return;
    if (unseen.current) {
      unseen.current = false;
      return;
    }
    change('');
    setDone(null);
    await invoke('capture:close', undefined);
  };

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => {
      setDone(null);
      unseen.current = false;
      if (mayClose.current) void invoke('capture:close', undefined);
    }, UNDO_MS);
    return () => clearTimeout(timer);
  }, [done]);

  // At every render, so also when a letter changes nothing else, and while the window is hidden.
  useEffect(fitWindow);

  const reading = answer?.reading;
  const options = reading?.who.kind === 'choose' ? reading.who.options : [];
  const student = reading ? studentOf(reading, shownPick) : null;
  /** Whether what is shown is for the line in the field. */
  const current = answer?.line === line;
  const pickOption = (option: CaptureStudent | undefined) => {
    if (option && current && reading) pick({ id: option.id, named: reading.named });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // Enter and Escape then belong to the input method.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { key, code, altKey, shiftKey } = event;
    const command = event.metaKey || event.ctrlKey;
    const does = (action: () => void) => {
      event.preventDefault();
      action();
    };

    if (key === 'Escape') return does(() => event.repeat || void close());
    // By the key and not by what it types: ⌥1 is ¡ and ⌥T is † on a Mac.
    if (altKey && !command && !shiftKey) {
      const number = /^(?:Digit|Numpad)([1-3])$/.exec(code);
      if (number) return does(() => pickOption(options[Number(number[1]) - 1]));
      if (code === 'KeyT') return does(() => run(() => saveLine(true, current)));
    }
    if (event.target !== field.current) return; // Enter on Undo presses it
    if (command && !altKey && !shiftKey && key.toLowerCase() === 'z' && !line && done?.undoId) return does(undo);
    if (command || altKey || shiftKey) return;
    if (key === 'Enter') return does(() => event.repeat || run(() => saveLine(false, current)));
    if (options.length && (key === 'ArrowDown' || key === 'ArrowUp')) {
      const at = options.findIndex((option) => option === student);
      const last = options.length - 1;
      const next = key === 'ArrowDown' ? (at === last ? 0 : at + 1) : at <= 0 ? last : at - 1;
      return does(() => pickOption(options[next]));
    }
  };

  const practice = done?.practice || student?.practice || options.some((option) => option.practice);
  return (
    <div onKeyDown={onKeyDown}>
      <h1 className="read-out">Quick capture</h1>
      <Field
        label="Student, tag, note"
        // Always there, so that the window does not change its height for it.
        help={LEAVE_OUT}
        type="text"
        ref={field}
        value={line}
        onChange={type}
        role="combobox"
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={options.length && student ? `${listId}-${student.id}` : undefined}
        autoFocus
      />
      {/* The answer to the line before stays for a moment, or the box would flicker at every letter. */}
      <div className={answer && !current ? 'capture-old' : undefined}>
        <ul id={listId} role="listbox" aria-label="Students" className="capture-options" hidden={!options.length}>
          {options.map((option, i) => (
            <li
              key={option.id}
              id={`${listId}-${option.id}`}
              role="option"
              aria-selected={option === student}
              onMouseDown={(event) => event.preventDefault()} // the field keeps the focus
              onClick={() => pickOption(option)}
            >
              <kbd>{i + 1}</kbd>
              {fullName(option)}
            </li>
          ))}
        </ul>
        {reading?.who.kind === 'choose' && reading.who.more && <p className="help">{MORE_FIT}</p>}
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
    <p role="status" className="read-out" data-testid="said">
      {said}
    </p>
  );
}
