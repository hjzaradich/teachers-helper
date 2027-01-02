import { toNumber } from '../../../../../shared/labs/draft';
import { numberText } from '../../../../../shared/labs/words';
import { ErrorText } from '../../../components/ErrorText';
import { useLibrary } from '../../library/useLibrary';
import { AskForm, UnitMenu, UnitName, unitStillThere } from './AskForm';
import { AskField } from './fields';
import { firstProblem, OUTLINE_LIMITS } from './limits';
import { MaterialPicker, problemWithFiles, type TickedFile } from './MaterialPicker';
import { movedTo, useAskForm, type AskFormProps, type UnitTyped } from './useAskForm';

interface OutlineTyped extends UnitTyped {
  unit: string;
  topic: string;
  classMinutes: string;
  days: string;
  notes: string;
  /** Files of the unit, in the order she ticked them. */
  ticked: TickedFile[];
}

export function OutlineForm(props: AskFormProps<'lesson-outline'>) {
  const { ask, files, unit, units } = props;
  const library = useLibrary();

  const form = useAskForm<OutlineTyped>({
    type: 'lesson-outline',
    props,
    start: () => (ask ? typedFrom(ask, files) : blank(unit)),
    arrive: (typed) => (unit && unit.id !== typed.unitId ? { ...movedTo(typed, unit), ticked: [] } : typed),
    read: (typed) => {
      const unitId = unitStillThere(typed.unitId, units);
      const problem = firstProblem(typed, OUTLINE_LIMITS) ?? problemWithFiles(typed.ticked, unitId, library.data);
      if (problem) return { problem };
      return {
        type: 'lesson-outline',
        unitId,
        input: {
          topic: typed.topic,
          unit: typed.unit,
          classMinutes: toNumber(typed.classMinutes),
          days: toNumber(typed.days),
          misconceptions: [],
          notes: typed.notes,
        },
        materialIds: typed.ticked.map(({ id }) => id),
      };
    },
  });
  const { typed, set } = form;
  /** For a field of its own. */
  const field = (name: keyof typeof OUTLINE_LIMITS) => ({
    field: name,
    value: typed[name],
    limit: OUTLINE_LIMITS[name],
    onChange: (value: string) => set({ [name]: value }),
  });

  return (
    <AskForm form={form}>
      <UnitMenu
        typed={typed}
        units={units}
        // The files of one unit are not those of another.
        set={(patch) => set(patch.unitId === typed.unitId ? patch : { ...patch, ticked: [] })}
      />
      <UnitName value={typed.unit} limit={OUTLINE_LIMITS.unit} onChange={(name) => set({ unit: name })} />
      <AskField {...field('topic')} label="Topic" help="What the lesson is about, or the question it answers." long />
      <div className="ask-line">
        <AskField {...field('classMinutes')} label="Minutes in a class" />
        <AskField {...field('days')} label="Days" />
      </div>
      <ErrorText text={library.error} />
      <MaterialPicker
        library={library.data}
        unitId={unitStillThere(typed.unitId, units)}
        ticked={typed.ticked}
        onChange={(ticked) => set({ ticked })}
      />
      <AskField {...field('notes')} label="Anything else" help="Such as what students know already." long />
    </AskForm>
  );
}

const blank = (unit: AskFormProps['unit']): OutlineTyped => ({
  unitId: unit?.id ?? null,
  unit: unit?.name ?? '',
  topic: '',
  classMinutes: '50',
  days: '1',
  notes: '',
  ticked: [],
});

const typedFrom = ({ unitId, input }: NonNullable<AskFormProps<'lesson-outline'>['ask']>, files: AskFormProps['files']): OutlineTyped => ({
  unitId,
  unit: input.unit,
  topic: input.topic,
  classMinutes: numberText(input.classMinutes),
  days: numberText(input.days),
  notes: input.notes,
  ticked: files.map(({ materialId, name, complete }) => ({ id: materialId, name, cut: !complete })),
});
