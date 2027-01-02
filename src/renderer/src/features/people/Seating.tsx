import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import type { PeopleInvoke, RosterStudent } from '../../../../shared/contract/people';
import { shownNames } from '../../../../shared/people/names';
import { fillSeats, MOST_SEATS_EACH_WAY, outsideGrid, type Seat } from '../../../../shared/people/seating';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { PracticeNote } from '../../components/PracticeNote';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { NoteForm } from './NoteForm';
import './style.css';

/** A pointer that moves this far while pressed is dragging, and no longer clicking. */
const DRAG_PIXELS = 5;
const CANCELLED = 'Cancelled. Nothing moved.';
const ARROWS: Record<string, [rows: number, cols: number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

type ClassDetail = PeopleInvoke['classes:get'][1];

/** A seat, or null for the list of those without one. */
type Place = Seat | null;

const inWords = ({ row, col }: Seat) => `row ${row + 1}, seat ${col + 1}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const seatKey = ({ row, col }: Seat) => `${row},${col}`;

export function Seating() {
  const { id = '' } = useParams();
  const { data, error } = useQuery('classes:get', { id }, ['class', 'enrolment', 'student', 'seat']);
  if (data) return <Chart key={id} {...data} />;
  return (
    <main className="screen">
      <BackToClass id={id} />
      <h1>Seating</h1>
      <ErrorText text={error} />
    </main>
  );
}

function BackToClass({ id }: { id: string }) {
  return (
    <p className="back">
      <Link to={`/classes/${id}`}>Back to the class</Link>
    </p>
  );
}

function Chart({ info, students }: ClassDetail) {
  const { id: classId, seatRows: rows, seatCols: cols } = info;
  const names = shownNames(students);
  const nameOf = (studentId: string) => names.get(studentId) ?? '';
  const sitting = new Map(students.flatMap((each) => (each.seat ? [[seatKey(each.seat), each] as const] : [])));
  const waiting = students.filter((each) => !each.seat);

  const [said, say] = useState('');
  /** Who was picked up by keyboard. */
  const [held, setHeld] = useState<string | null>(null);
  /** Whose note is being written. */
  const [noting, setNoting] = useState<string | null>(null);
  /** The seat the Tab key comes to, which is the one last in focus. */
  const [current, setCurrent] = useState<Seat | null>(null);
  const inside = current && current.row < rows && current.col < cols ? current : { row: 0, col: 0 };
  const { error, run } = useAction();
  const screen = useRef<HTMLElement>(null);
  const find = (selector: string) => screen.current?.querySelector<HTMLElement>(selector);
  const focusSeat = (seat: Seat) => find(`[data-seat="${seatKey(seat)}"] > button`)?.focus();

  const move = (studentId: string, to: Place) =>
    run(async () => {
      const student = students.find((each) => each.id === studentId);
      // Nothing to do for one from the list who is put back on it.
      if (!student || (!to && !student.seat)) return;
      const there = to && sitting.get(seatKey(to));
      if (there?.id === studentId) return say(`${nameOf(studentId)} stays in ${inWords(to!)}.`);
      await invoke('classes:setSeat', { id: classId, studentId, seat: to });
      const name = nameOf(studentId);
      if (!to) say(`${name} went to the list.`);
      else if (!there) say(`${name} is in ${inWords(to)}.`);
      else if (student.seat) say(`${name} and ${nameOf(there.id)} changed places.`);
      else say(`${name} is in ${inWords(to)}. ${nameOf(there.id)} went to the list.`);
    });

  const cancelHeld = () => {
    setHeld(null);
    say(CANCELLED);
  };
  const pickUp = (student: RosterStudent) => {
    setHeld(student.id);
    say(`Picked up ${nameOf(student.id)}. Move with the arrow keys, Enter puts down, Escape cancels.`);
    const free = fillSeats(students, rows, cols).placed[0]?.seat;
    focusSeat(student.seat ?? free ?? { row: 0, col: 0 });
  };
  const putDown = (to: Seat) => {
    const studentId = held!;
    setHeld(null);
    void move(studentId, to);
  };
  const openNote = (studentId: string) => {
    if (held) cancelHeld();
    setNoting(studentId);
  };
  const closeNote = () => {
    const studentId = noting;
    setNoting(null);
    requestAnimationFrame(() => find(`[data-student="${studentId}"]`)?.focus());
  };

  const { drag, startPress, wasDragged } = useDrag({
    onStart: () => setHeld(null),
    onDrop: (studentId, to) => void move(studentId, to),
    onCancel: () => say(CANCELLED),
  });

  /** A click with no pointer behind it comes from Enter or the space bar. */
  const byKeyboard = (event: MouseEvent) => event.detail === 0;

  const clickSeat = (event: MouseEvent, seat: Seat) => {
    if (wasDragged()) return;
    const student = sitting.get(seatKey(seat));
    if (byKeyboard(event)) {
      if (held) putDown(seat);
      else if (student) pickUp(student);
    } else if (student) openNote(student.id);
    else if (held) cancelHeld();
  };

  const onSeatKey = (event: KeyboardEvent, seat: Seat) => {
    const arrow = ARROWS[event.key];
    if (arrow) {
      event.preventDefault();
      const to = {
        row: Math.min(rows - 1, Math.max(0, seat.row + arrow[0])),
        col: Math.min(cols - 1, Math.max(0, seat.col + arrow[1])),
      };
      focusSeat(to);
      if (held) {
        const there = sitting.get(seatKey(to));
        const who = !there ? 'empty' : there.id === held ? `where ${nameOf(held)} was` : `where ${nameOf(there.id)} sits`;
        say(`${capital(inWords(to))}, ${who}.`);
      }
      return;
    }
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    const studentId = held ?? sitting.get(seatKey(seat))?.id;
    if (!studentId) return;
    event.preventDefault();
    setHeld(null);
    void move(studentId, null);
  };

  /** What is picked up is let go when the focus leaves the chart. */
  const onLeave = (event: FocusEvent) => {
    if (held && !event.currentTarget.contains(event.relatedTarget)) cancelHeld();
  };

  const fill = () =>
    run(async () => {
      setHeld(null);
      const { placed, left } = fillSeats(students, rows, cols);
      for (const { id, seat } of placed) await invoke('classes:setSeat', { id: classId, studentId: id, seat });
      const seated = `Seated ${placed.length} ${placed.length === 1 ? 'student' : 'students'}.`;
      if (left) say(`${seated} ${left} ${left === 1 ? 'is' : 'are'} left without a seat.`);
      else say(placed.length ? seated : 'Everyone has a seat.');
    });

  const escape = () => {
    if (held) cancelHeld();
    else if (noting) closeNote();
  };

  return (
    <main className="screen people-seating" ref={screen} onKeyDown={onEscape(escape)}>
      <BackToClass id={classId} />
      <h1>Seating</h1>
      <p className="people-quiet">{info.name}</p>
      {info.practice && <PracticeNote />}
      <GridSize classId={classId} rows={rows} cols={cols} students={students}>
        <button type="button" onClick={() => void fill()}>
          Fill by last name
        </button>
      </GridSize>
      <p className="help">
        Drag a name to a seat, or press Enter on it and use the arrow keys. Delete sends a seated student back to the
        list. Click a seated student to write a note.
      </p>
      <p className="people-said" aria-live="polite" data-testid="seating-said">
        {said}
      </p>
      <ErrorText text={error} />
      <div className="people-room">
        <section
          className={drag?.over === null ? 'people-waiting people-over' : 'people-waiting'}
          data-drop="list"
          data-testid="seating-waiting"
        >
          <h2 id="seating-waiting">Without a seat</h2>
          {waiting.length === 0 && <p className="help">Everyone has a seat.</p>}
          <ul aria-labelledby="seating-waiting">
            {waiting.map((student) => (
              <li key={student.id}>
                <button
                  type="button"
                  className={held === student.id ? 'people-held' : undefined}
                  aria-label={student.name}
                  data-student={student.id}
                  onPointerDown={(event) => startPress(event, student.id)}
                  onClick={(event) => byKeyboard(event) && pickUp(student)}
                >
                  {nameOf(student.id)}
                </button>
              </li>
            ))}
          </ul>
        </section>
        <div className="people-chart">
          <p className="people-front">Front of the room</p>
          <div
            className="people-seats"
            role="group"
            aria-label="Seats"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
            onBlur={onLeave}
          >
            {Array.from({ length: rows * cols }, (_, i) => {
              const seat = { row: Math.floor(i / cols), col: i % cols };
              const key = seatKey(seat);
              const student = sitting.get(key);
              const tabbable = key === seatKey(inside);
              const over = drag?.over && seatKey(drag.over) === key;
              return (
                <div key={key} className="people-seat" data-seat={key} data-drop={key}>
                  <button
                    type="button"
                    className={[student && 'people-taken', student && held === student.id && 'people-held', over && 'people-over']
                      .filter(Boolean)
                      .join(' ')}
                    aria-label={`${capital(inWords(seat))}: ${student?.name ?? 'empty'}`}
                    data-student={student?.id}
                    tabIndex={tabbable ? 0 : -1}
                    onFocus={() => setCurrent(seat)}
                    onPointerDown={student && ((event) => startPress(event, student.id))}
                    onClick={(event) => clickSeat(event, seat)}
                    onKeyDown={(event) => onSeatKey(event, seat)}
                  >
                    {student && nameOf(student.id)}
                  </button>
                  {student && tabbable && !held && !drag && noting !== student.id && (
                    <button type="button" className="people-add-note" onClick={() => openNote(student.id)}>
                      Add note
                    </button>
                  )}
                  {student && noting === student.id && (
                    // On the side of the seat with more room.
                    <div className={seat.col < cols / 2 ? 'people-beside' : 'people-beside people-beside-left'}>
                      <h2>{student.name}</h2>
                      <NoteForm studentId={student.id} source="seat" onDone={closeNote} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {drag && (
        <div className="people-dragged" aria-hidden="true" style={{ left: drag.x, top: drag.y }}>
          {nameOf(drag.studentId)}
        </div>
      )}
    </main>
  );
}

interface GridSizeProps {
  classId: string;
  rows: number;
  cols: number;
  students: RosterStudent[];
  children: ReactNode;
}

/** Rows and seats in a row. A smaller size asks first if someone would lose their seat. */
function GridSize({ classId, rows, cols, students, children }: GridSizeProps) {
  const [asking, setAsking] = useState<{ rows: number; cols: number; from: HTMLSelectElement } | null>(null);
  const { error, run } = useAction();
  const resize = (size: { rows: number; cols: number }) =>
    void run(() => invoke('classes:setGrid', { id: classId, ...size }));
  const choose = (size: { rows: number; cols: number }, from: HTMLSelectElement) => {
    if (outsideGrid(students, size.rows, size.cols).length) setAsking({ ...size, from });
    else resize(size);
  };
  const answered = () => {
    asking?.from.focus();
    setAsking(null);
  };
  const lost = asking ? outsideGrid(students, asking.rows, asking.cols).length : 0;

  return (
    <>
      <div className="people-grid-size">
        <SizeSelect label="Rows" value={rows} onChange={(n, from) => choose({ rows: n, cols }, from)} />
        <SizeSelect label="Seats in a row" value={cols} onChange={(n, from) => choose({ rows, cols: n }, from)} />
        {children}
      </div>
      {asking && (
        <Question
          text={`Make the seating chart smaller? ${lost} ${
            lost === 1 ? 'student would lose their seat' : 'students would lose their seats'
          } and go to the list.`}
          yes="Make it smaller"
          no="Keep the size"
          onYes={() => {
            resize({ rows: asking.rows, cols: asking.cols });
            answered();
          }}
          onNo={answered}
        />
      )}
      <ErrorText text={error} />
    </>
  );
}

interface SizeSelectProps {
  label: string;
  value: number;
  onChange(value: number, from: HTMLSelectElement): void;
}

function SizeSelect({ label, value, onChange }: SizeSelectProps) {
  const id = useId();
  return (
    <span>
      <label htmlFor={id}>{label}</label>{' '}
      <select id={id} value={value} onChange={(event) => onChange(Number(event.target.value), event.target)}>
        {Array.from({ length: MOST_SEATS_EACH_WAY }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </select>
    </span>
  );
}

interface Drag {
  studentId: string;
  x: number;
  y: number;
  /** Where letting go would put them. Undefined: nowhere. */
  over: Place | undefined;
}

interface DragActions {
  onStart(): void;
  onDrop(studentId: string, to: Place): void;
  onCancel(): void;
}

function placeAt(x: number, y: number): Place | undefined {
  const drop = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]')?.dataset.drop;
  if (drop === undefined) return undefined;
  if (drop === 'list') return null;
  const [row, col] = drop.split(',').map(Number);
  return { row: row!, col: col! };
}

/** Dragging with pointer events. A short press stays a click. */
function useDrag(actions: DragActions) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragged = useRef(false);
  const stop = useRef<() => void>(undefined);
  // The newest, for the listeners that stay from the press to its end.
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => () => stop.current?.(), []);

  const startPress = (press: PointerEvent, studentId: string) => {
    if (press.button !== 0) return;
    stop.current?.();
    let dragging = false;
    let cancelled = false;

    const onMove = ({ clientX: x, clientY: y }: globalThis.PointerEvent) => {
      if (cancelled) return;
      if (!dragging) {
        if (Math.hypot(x - press.clientX, y - press.clientY) <= DRAG_PIXELS) return;
        dragging = true;
        latest.current.onStart();
      }
      setDrag({ studentId, x, y, over: placeAt(x, y) });
    };
    const end = () => {
      stop.current?.();
      setDrag(null);
      // The click that may follow is the end of the drag, and is over by the next task.
      if (dragging) {
        dragged.current = true;
        setTimeout(() => (dragged.current = false));
      }
    };
    const onUp = ({ clientX, clientY }: globalThis.PointerEvent) => {
      const to = dragging && !cancelled ? placeAt(clientX, clientY) : undefined;
      end();
      if (to !== undefined) latest.current.onDrop(studentId, to);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || !dragging || cancelled) return;
      // Before the note form, which would take Escape for itself.
      event.preventDefault();
      cancelled = true;
      setDrag(null);
      latest.current.onCancel();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', onKey, true);
    stop.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', onKey, true);
    };
  };

  return { drag, startPress, wasDragged: () => dragged.current };
}
