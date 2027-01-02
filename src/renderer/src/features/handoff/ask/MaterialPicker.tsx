import { useId, useRef } from 'react';
import type { LibraryView, Material } from '../../../../../shared/contract/library';
import { ErrorText } from '../../../components/ErrorText';
import { useFieldProblem } from './fields';
import { FILE_LIMITS, inWords, type FieldProblem } from './limits';
import { isSurelyCut, whyNoText } from './teaching-files';

export interface TickedFile {
  id: string;
  /** As it was when she ticked it, or when the request that she changes was made. */
  name: string;
  /** Only its beginning went into that request. */
  cut?: boolean;
}

const LABEL = 'Files from this unit';

const unitsOf = (library: LibraryView) => library.courses.flatMap(({ units }) => units);
/** Those of a unit. */
export const filesOf = (library: LibraryView, unitId: string | null): Material[] =>
  unitsOf(library).find(({ id }) => id === unitId)?.materials ?? [];

/** What is wrong with the ticks, as far as it can be told here. */
export function problemWithFiles(ticked: TickedFile[], unitId: string | null, library: LibraryView | undefined): FieldProblem | null {
  const problem = (text: string) => ({ field: 'files', text });
  const files = library && filesOf(library, unitId);
  const gone = files && ticked.find(({ id }) => !files.some((file) => file.id === id));
  if (gone) return problem(`has “${gone.name}” ticked, which is no longer there. Take off its tick. If you put the file back, tick it again`);
  if (ticked.length > FILE_LIMITS.files) return problem(`has ${ticked.length} files ticked. Keep it to ${FILE_LIMITS.files}`);
  return null;
}

interface MaterialPickerProps {
  library: LibraryView | undefined;
  unitId: string | null;
  /** In the order she ticked them. */
  ticked: TickedFile[];
  onChange(ticked: TickedFile[]): void;
}

/** The files of a unit, for her to tick those whose text goes to Claude. */
export function MaterialPicker({ library, unitId, ticked, onChange }: MaterialPickerProps) {
  const helpId = useId();
  const group = useRef<HTMLFieldSetElement>(null);
  const { errorId, error } = useFieldProblem('files', LABEL);
  const files = library ? filesOf(library, unitId) : [];
  const gone = library ? ticked.filter(({ id }) => !files.some((file) => file.id === id)) : [];
  const nothing = library && whyNothing(library, unitId, 'tick');
  const without = (id: string) => ticked.filter((file) => file.id !== id);

  return (
    <fieldset
      className="ask-ticks ask-files"
      ref={group}
      tabIndex={-1}
      data-field="files"
      aria-describedby={[helpId, errorId].filter(Boolean).join(' ')}
    >
      <legend>{LABEL}</legend>
      <div className="help" id={helpId}>
        <p>Tick teaching materials only, never student work.</p>
        <p>
          Claude gets the text of up to {FILE_LIMITS.files} files: the first {inWords(FILE_LIMITS.each)} characters of each, and{' '}
          {inWords(FILE_LIMITS.together)} in all. If they have more, those you ticked first come first. You see all of it before it is sent.
        </p>
      </div>
      {nothing && <p className="ask-nothing">{nothing}</p>}
      {(files.length > 0 || gone.length > 0) && (
        <ul>
          {files.map((file) => {
            const why = whyNoText(file);
            const tick = ticked.find(({ id }) => id === file.id);
            const isTicked = tick !== undefined;
            return (
              <Tick
                key={file.id}
                name={file.name}
                folders={file.folders}
                ticked={isTicked}
                // A tick that is there can always be taken off.
                disabled={why !== null && !isTicked}
                about={why ?? howCut(file, tick)}
                onTick={(on) => onChange(on ? [...without(file.id), { id: file.id, name: file.name }] : without(file.id))}
              />
            );
          })}
          {gone.map(({ id, name }) => (
            <Tick
              key={id}
              name={name}
              ticked
              about="This file is no longer in this unit."
              onTick={() => {
                onChange(without(id));
                group.current?.focus(); // its row goes
              }}
            />
          ))}
        </ul>
      )}
      <ErrorText text={error} id={errorId} />
    </fieldset>
  );
}

function howCut(file: Material, tick: TickedFile | undefined): string | null {
  if (isSurelyCut(file)) return 'Only the beginning of this file goes to Claude.';
  // How much of it goes now, only reading it tells.
  return tick?.cut ? 'Only the beginning of this file was in the request.' : null;
}

/** Why there is nothing to tick, or why it cannot be read now. */
export function whyNothing(library: LibraryView, unitId: string | null, verb: 'tick' | 'choose'): string | null {
  const units = unitsOf(library);
  const unit = units.find(({ id }) => id === unitId);
  if (units.length === 0) return `You have no units yet, so there are no files to ${verb}.`;
  if (!unit) return `Choose your unit above to ${verb === 'tick' ? 'tick files' : 'choose a file'} from it.`;
  if (!library.available) return 'Your library folder cannot be opened just now, so no files can be read.';
  if (unit.missing) return 'The folder of this unit cannot be found just now, so its files cannot be read.';
  return unit.materials.length === 0 ? 'There are no files in this unit yet.' : null;
}

interface TickProps {
  name: string;
  /** Those that a file is in. */
  folders?: string[];
  ticked: boolean;
  disabled?: boolean;
  /** A line under the name. */
  about: string | null;
  onTick(ticked: boolean): void;
}

/** A row of a list with something to tick. */
export function Tick({ name, folders = [], ticked, disabled, about, onTick }: TickProps) {
  const aboutId = useId();
  return (
    <li>
      <label className="check">
        <input
          type="checkbox"
          checked={ticked}
          disabled={disabled}
          aria-describedby={about === null ? undefined : aboutId}
          onChange={(event) => onTick(event.target.checked)}
        />
        <span>
          {name}
          {folders.length > 0 && <span className="quiet"> in {folders.join(' › ')}</span>}
        </span>
      </label>
      {about !== null && (
        <p className="help" id={aboutId}>
          {about}
        </p>
      )}
    </li>
  );
}
