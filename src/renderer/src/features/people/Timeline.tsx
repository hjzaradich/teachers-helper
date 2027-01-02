import { useId, useState, type ReactNode } from 'react';
import type { TimelineEntry } from '../../../../shared/contract/people';
import { ContactForm, METHOD_WORDS } from './ContactForm';
import { NoteEditor } from './NoteForm';

const KINDS: { kind: TimelineEntry['kind']; label: string }[] = [
  { kind: 'note', label: 'Notes' },
  { kind: 'score', label: 'Scores' },
  { kind: 'contact', label: 'Family contacts' },
  { kind: 'sample', label: 'Work samples' },
];

/** A day has no time, so no time zone may move it. "Jan 8, 2027" */
const dayWords = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

const keyOf = (entry: TimelineEntry) =>
  entry.kind === 'note'
    ? entry.note.id
    : entry.kind === 'contact'
      ? entry.contact.id
      : entry.kind === 'sample'
        ? entry.sample.id
        : entry.assignmentId;

interface TimelineProps {
  entries: TimelineEntry[];
  onDelete(kind: 'note' | 'contact', id: string): void;
}

export function Timeline({ entries, onDelete }: TimelineProps) {
  const [hidden, setHidden] = useState<TimelineEntry['kind'][]>([]);
  const shown = entries.filter(({ kind }) => !hidden.includes(kind));

  return (
    <>
      <h2>Timeline</h2>
      <fieldset className="people-filters">
        <legend>Show</legend>
        {KINDS.map(({ kind, label }) => (
          <label key={kind} className="check">
            <input
              type="checkbox"
              checked={!hidden.includes(kind)}
              onChange={(event) =>
                setHidden(event.target.checked ? hidden.filter((each) => each !== kind) : [...hidden, kind])
              }
            />
            {label}
          </label>
        ))}
      </fieldset>
      {shown.length === 0 && (
        <p className="help">{entries.length === 0 ? 'Nothing here yet.' : 'Nothing to show with these boxes.'}</p>
      )}
      <ul className="people-list" aria-label="Timeline">
        {shown.map((entry) => (
          <li key={keyOf(entry)}>
            <Entry entry={entry} onDelete={onDelete} />
          </li>
        ))}
      </ul>
    </>
  );
}

function Entry({ entry, onDelete }: { entry: TimelineEntry; onDelete: TimelineProps['onDelete'] }) {
  switch (entry.kind) {
    case 'note': {
      const { note } = entry;
      return (
        <Editable
          about={['Note', dayWords(note.day), note.tag?.name]}
          editor={(done) => <NoteEditor note={note} onDone={done} />}
          onDelete={() => onDelete('note', note.id)}
        >
          {note.text}
        </Editable>
      );
    }
    case 'contact': {
      const { contact } = entry;
      return (
        <Editable
          about={['Family contact', dayWords(contact.day), contact.method && METHOD_WORDS[contact.method]]}
          editor={(done) => <ContactForm studentId={contact.studentId} contact={contact} onDone={done} />}
          onDelete={() => onDelete('contact', contact.id)}
        >
          {contact.topic}
          {contact.outcome && <span className="people-outcome">Outcome: {contact.outcome}</span>}
        </Editable>
      );
    }
    case 'sample':
      return (
        <>
          <About words={['Work sample', dayWords(entry.sample.day)]} />
          <p>{entry.sample.title}</p>
        </>
      );
    case 'score':
      return <Score entry={entry} />;
  }
}

const About = ({ words }: { words: (string | null | undefined | false)[] }) => (
  <p className="people-quiet">{words.filter(Boolean).join(' · ')}</p>
);

interface EditableProps {
  about: (string | null | undefined)[];
  children: ReactNode;
  editor(done: () => void): ReactNode;
  onDelete(): void;
}

function Editable({ about, children, editor, onDelete }: EditableProps) {
  const [editing, setEditing] = useState(false);
  const textId = useId();
  if (editing) return editor(() => setEditing(false));
  return (
    <>
      <About words={about} />
      <p className="people-text" id={textId}>
        {children}
      </p>
      <div className="people-buttons">
        <button type="button" aria-describedby={textId} onClick={() => setEditing(true)}>
          Edit
        </button>
        <button type="button" aria-describedby={textId} onClick={onDelete}>
          Delete
        </button>
      </div>
    </>
  );
}

function Score({ entry }: { entry: Extract<TimelineEntry, { kind: 'score' }> }) {
  const marks = [
    entry.percent !== null && `${entry.percent}%`,
    entry.status === 'missing' && 'Missing',
    entry.status === 'excused' && 'Excused',
    entry.late && 'Late',
    !entry.final && 'Not final yet',
  ];
  return (
    <>
      <About words={['Score', dayWords(entry.day)]} />
      <p className="people-text">{entry.title}</p>
      <About words={marks} />
      {entry.comments.map(({ criterion, text }, i) => (
        <p key={i} className="people-text">
          {criterion ? `${criterion}: ${text}` : text}
        </p>
      ))}
    </>
  );
}
