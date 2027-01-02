import { useId } from 'react';
import type { LibraryView, Material } from '../../../../../shared/contract/library';
import { toNumber } from '../../../../../shared/labs/draft';
import { numberText } from '../../../../../shared/labs/words';
import { ErrorText } from '../../../components/ErrorText';
import { useLibrary } from '../../library/useLibrary';
import { AskForm, UnitMenu, unitStillThere } from './AskForm';
import { AskField, AskSelect } from './fields';
import { DIRECTIONS_FILE, firstProblem, inWords, RUBRIC_LIMITS, type FieldProblem } from './limits';
import { filesOf, whyNothing, type TickedFile } from './MaterialPicker';
import { whyCannotGo, whyNoText } from './teaching-files';
import { useAskForm, type AskFormProps, type UnitTyped } from './useAskForm';

interface RubricTyped extends UnitTyped {
  assignment: string;
  /** Where the directions are. What she gave for the other way stays here, and does not go. */
  way: 'pasted' | 'file';
  directions: string;
  /** A file of the unit. */
  file: TickedFile | null;
  sendFile: boolean;
  levelsPerCriterion: string;
  totalPoints: string;
  notes: string;
}

export function RubricForm(props: AskFormProps<'rubric-draft'>) {
  const { ask, files, unit, units } = props;
  const library = useLibrary();

  const form = useAskForm<RubricTyped>({
    type: 'rubric-draft',
    props,
    start: () => (ask ? typedFrom(ask, files) : blank(unit)),
    arrive: (typed) => (unit && unit.id !== typed.unitId ? { ...typed, unitId: unit.id, file: null } : typed),
    read: (typed) => {
      const unitId = unitStillThere(typed.unitId, units);
      const fromFile = typed.way === 'file';
      const directions = fromFile ? '' : typed.directions;
      const limits = { ...RUBRIC_LIMITS, directions: { ...RUBRIC_LIMITS.directions, needed: !fromFile } };
      const problem = firstProblem({ ...typed, directions }, limits) ?? (fromFile ? problemWithFile(typed.file, unitId, library.data) : null);
      if (problem) return { problem };
      return {
        type: 'rubric-draft',
        unitId,
        input: {
          assignment: typed.assignment,
          directions,
          levelsPerCriterion: toNumber(typed.levelsPerCriterion),
          totalPoints: typed.totalPoints.trim() === '' ? null : toNumber(typed.totalPoints),
          notes: typed.notes,
        },
        materialId: fromFile ? typed.file!.id : null,
        sendFile: fromFile && typed.sendFile,
      };
    },
  });
  const { typed, set } = form;
  /** For a field of its own. */
  const field = (name: keyof typeof RUBRIC_LIMITS) => ({
    field: name,
    value: typed[name],
    limit: RUBRIC_LIMITS[name],
    onChange: (value: string) => set({ [name]: value }),
  });

  return (
    <AskForm form={form}>
      <UnitMenu
        typed={typed}
        units={units}
        // The files of one unit are not those of another.
        set={(patch) => set(patch.unitId === typed.unitId ? patch : { ...patch, file: null })}
      />
      <AskField {...field('assignment')} label="Assignment" help="What it is called." />
      <WayChoice way={typed.way} onChange={(way) => set({ way })} />
      {typed.way === 'pasted' ? (
        <>
          {typed.file && (
            <p className="ask-stays">The file “{typed.file.name}” does not go to Claude. It is still chosen if you change back.</p>
          )}
          <div className="ask-directions">
            <AskField {...field('directions')} label="Directions" help="Paste what students get, with any points it names." long />
          </div>
        </>
      ) : (
        <>
          {typed.directions.trim() !== '' && (
            <p className="ask-stays">What you pasted does not go to Claude. It is still here if you change back.</p>
          )}
          <ErrorText text={library.error} />
          <FileMenu
            library={library.data}
            unitId={unitStillThere(typed.unitId, units)}
            file={typed.file}
            onChange={(file) => set({ file })}
          />
          <FileToo checked={typed.sendFile} onChange={(sendFile) => set({ sendFile })} />
        </>
      )}
      <AskField {...field('levelsPerCriterion')} label="Levels for each criterion" />
      <AskField {...field('totalPoints')} label="Points in all" help="Leave it empty if you do not want to say." />
      <AskField {...field('notes')} label="Anything else" help="Such as what matters most to you in this work." long />
    </AskForm>
  );
}

const blank = (unit: AskFormProps['unit']): RubricTyped => ({
  unitId: unit?.id ?? null,
  assignment: '',
  way: 'pasted',
  directions: '',
  file: null,
  sendFile: false,
  levelsPerCriterion: '4',
  totalPoints: '',
  notes: '',
});

const typedFrom = (
  { unitId, input, materialId, sendFile }: NonNullable<AskFormProps<'rubric-draft'>['ask']>,
  files: AskFormProps['files'],
): RubricTyped => ({
  unitId,
  assignment: input.assignment,
  way: materialId === null ? 'pasted' : 'file',
  directions: input.directions,
  file: materialId === null ? null : { id: materialId, name: files.find((file) => file.materialId === materialId)?.name ?? 'A file' },
  sendFile,
  levelsPerCriterion: numberText(input.levelsPerCriterion),
  totalPoints: input.totalPoints === null ? '' : numberText(input.totalPoints),
  notes: input.notes,
});

const findFile = (file: TickedFile | null, unitId: string | null, library: LibraryView): Material | undefined =>
  filesOf(library, unitId).find(({ id }) => id === file?.id);

/** What is wrong with the file, as far as it can be told here. */
function problemWithFile(file: TickedFile | null, unitId: string | null, library: LibraryView | undefined): FieldProblem | null {
  if (!file) return { field: 'file', text: 'is not chosen yet' };
  const problem = (why: string) => ({ field: 'file', text: `has “${file.name}” chosen, which ${why}` });
  if (!library) return null; // the main process tells
  const found = findFile(file, unitId, library);
  if (!found) return problem('is no longer there. Choose another one');
  const why = whyCannotGo(found);
  return why === null ? null : problem(why);
}

function WayChoice({ way, onChange }: { way: RubricTyped['way']; onChange(way: RubricTyped['way']): void }) {
  const name = useId();
  const choice = (value: RubricTyped['way'], label: string) => (
    <label className="check">
      <input type="radio" name={name} checked={way === value} onChange={() => onChange(value)} />
      {label}
    </label>
  );
  return (
    <fieldset className="ask-ticks ask-ways">
      <legend>The directions</legend>
      {choice('pasted', 'Paste them here')}
      {choice('file', 'Use a file from this unit')}
    </fieldset>
  );
}

interface FileMenuProps {
  library: LibraryView | undefined;
  unitId: string | null;
  file: TickedFile | null;
  onChange(file: TickedFile | null): void;
}

function FileMenu({ library, unitId, file, onChange }: FileMenuProps) {
  const files = library ? filesOf(library, unitId) : [];
  const found = library && findFile(file, unitId, library);
  const options = [
    { value: '', label: 'Choose a file' },
    ...files.map(({ id, name, folders }) => ({ value: id, label: folders.length > 0 ? `${name} in ${folders.join(' › ')}` : name })),
  ];
  // Without this, the menu would show another one as if she had chosen that.
  if (file && !found) options.push({ value: file.id, label: file.name });
  const about = () => {
    if (!library) return null;
    if (file && !found) return `“${file.name}” is no longer in this unit. Choose another file.`;
    if (!found) return whyNothing(library, unitId, 'choose');
    const why = whyCannotGo(found);
    if (why !== null) return `This file ${why}.`;
    return whyNoText(found) && 'The app cannot read any text in this kind of file, so Claude gets the file itself.';
  };
  return (
    <>
      <p>Choose teaching materials only, never student work.</p>
      <AskSelect
        label="File with the directions"
        field="file"
        value={file?.id ?? ''}
        options={options}
        about={about()}
        help={
          `Claude gets the text of the file. If the app cannot read any text in it, or there are more than ${inWords(DIRECTIONS_FILE.characters)} characters, ` +
          `Claude gets the file itself, which can have up to ${DIRECTIONS_FILE.megabytes} MB. You see which it is before it is sent.`
        }
        onChange={(id) => {
          const chosen = files.find((one) => one.id === id);
          onChange(chosen ? { id, name: chosen.name } : id === file?.id ? file : null);
        }}
      />
    </>
  );
}

function FileToo({ checked, onChange }: { checked: boolean; onChange(checked: boolean): void }) {
  const helpId = useId();
  return (
    <div className="ask-too">
      <label className="check">
        <input type="checkbox" checked={checked} aria-describedby={helpId} onChange={(event) => onChange(event.target.checked)} />
        Send the file itself too
      </label>
      <p className="help" id={helpId}>
        For directions with a table or a picture, which the text alone does not show. Up to {DIRECTIONS_FILE.megabytes} MB.
      </p>
    </div>
  );
}
