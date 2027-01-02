import { useId } from 'react';
import { plainName } from '../../../../shared/people/names';
import { readRoster, type Known, type RosterForm, type RosterLine } from '../../../../shared/people/roster';
import { useQuery } from '../../hooks/useQuery';

/** What has been typed, read against the students she already has. No lines until those are known. */
export function useRoster(form: RosterForm, practice: boolean) {
  const students = useQuery('students:list', undefined, ['student', 'enrolment', 'class']);
  return {
    roster: students.data && readRoster(form, students.data, practice),
    error: students.error,
  };
}

interface NameListProps {
  form: RosterForm;
  onChange(form: RosterForm): void;
  roster: ReturnType<typeof readRoster> | undefined;
}

/** A box to paste names into, with what was read beneath it, to correct before it is saved. */
export function NameList({ form, onChange, roster }: NameListProps) {
  const boxId = useId();
  const edit = (key: string, patch: RosterForm['edits'][string]) =>
    onChange({ ...form, edits: { ...form.edits, [key]: { ...form.edits[key], ...patch } } });

  return (
    <>
      <div className="field people-paste">
        <label htmlFor={boxId}>Names, one on a line</label>
        <textarea
          id={boxId}
          rows={8}
          spellCheck={false}
          value={form.pasted}
          onChange={(event) => onChange({ ...form, pasted: event.target.value })}
        />
      </div>
      {roster && roster.lines.length > 0 && (
        <>
          <h2>What was read</h2>
          {roster.repeated.length > 0 && (
            <p className="help">These names are there twice: {roster.repeated.join(', ')}. Both are kept.</p>
          )}
          <ol className="people-read">
            {roster.lines.map((line, i) => (
              <li key={line.key}>
                <input
                  type="text"
                  aria-label={`Name ${i + 1}`}
                  maxLength={100}
                  spellCheck={false}
                  value={line.typed}
                  onChange={(event) => edit(line.key, { name: event.target.value })}
                />
                {line.matches.length > 0 && (
                  <SameStudent line={line} onAnswer={(id) => edit(line.key, { same: { name: plainName(line.name), id } })} />
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}

const where = ({ classNames }: Known) => (classNames.length ? `in ${classNames.join(', ')}` : 'who is in no class now');

function SameStudent({ line, onAnswer }: { line: RosterLine; onAnswer(id: string | null): void }) {
  const group = useId();
  const { matches, same, name } = line;
  const only = matches.length === 1 ? matches[0]! : null;
  const answer = (label: string, id: string | null) => (
    <label key={id ?? 'else'} className="check">
      <input type="radio" name={group} checked={same === id} onChange={() => onAnswer(id)} />
      {label}
    </label>
  );
  return (
    <fieldset className="question">
      <legend>
        {only
          ? `You already have a student called ${only.name}, ${where(only)}. Is this the same student?`
          : `You already have ${matches.length} students called ${name.trim()}. Is this one of them?`}
      </legend>
      {matches.map((match) =>
        answer(`The same student, ${where(match)}${only ? '' : ` (code ${match.code})`}`, match.id),
      )}
      {answer('Someone else', null)}
    </fieldset>
  );
}
