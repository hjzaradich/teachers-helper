import { useId, type KeyboardEvent } from 'react';
import { toNumber } from '../../../../../shared/labs/draft';
import { distinctNames, sameName } from '../../../../../shared/labs/find';
import { numberText } from '../../../../../shared/labs/words';
import { ErrorText } from '../../../components/ErrorText';
import { useQuery } from '../../../hooks/useQuery';
import { AskForm, UnitMenu, UnitName, unitStillThere } from './AskForm';
import { AskField, useFieldProblem } from './fields';
import { EQUIPMENT_LIMITS, firstProblem, LAB_LIMITS, problemWith, type FieldProblem } from './limits';
import { useAskForm, type AskFormProps, type UnitTyped } from './useAskForm';

interface LabTyped extends UnitTyped {
  unit: string;
  idea: string;
  classMinutes: string;
  periods: string;
  groupsPerSection: string;
  studentsPerGroup: string;
  budgetPerGroup: string;
  notes: string;
  /** What she ticked, unticked or added. Anything else in her equipment is as it was at first. */
  ticks: Tick[];
  /** In the field for one more. */
  newThing: string;
}

interface Tick {
  name: string;
  ticked: boolean;
}

/** The names on the form, each with its tick: her equipment first, then what she added here. */
function ticksOf(owned: string[], ticks: Tick[], atFirst: boolean): Tick[] {
  return distinctNames([...owned, ...ticks.map(({ name }) => name)]).map(
    (name) => ticks.find((tick) => sameName(tick.name, name)) ?? { name, ticked: atFirst },
  );
}

const withTick = (ticks: Tick[], tick: Tick): Tick[] => [...ticks.filter(({ name }) => !sameName(name, tick.name)), tick];

/** With what is still in the field for one more, so that it is not left out because she did not choose Add. */
function withNewThing(ticks: Tick[], newThing: string): Tick[] {
  const name = newThing.trim();
  return name ? withTick(ticks, { name, ticked: true }) : ticks;
}

export function LabForm(props: AskFormProps<'lab-draft'>) {
  const { ask, unit, units } = props;
  const equipment = useQuery('labs:equipment', undefined, ['lab', 'owned_equipment']);
  const owned = equipment.data?.filter((item) => item.owned).map(({ name }) => name) ?? [];
  // What she marks as hers after she asked is not part of the request.
  const atFirst = ask === null;

  const form = useAskForm<LabTyped>({
    type: 'lab-draft',
    props,
    start: () => (ask ? typedFrom(ask) : blank(unit)),
    read: (typed) => {
      const problem = firstProblem(typed, LAB_LIMITS) ?? problemWithNewThing(typed.newThing);
      if (problem) return { problem };
      const things = ticksOf(owned, withNewThing(typed.ticks, typed.newThing), atFirst).filter(({ ticked }) => ticked);
      if (things.length > EQUIPMENT_LIMITS.things) {
        return { problem: { field: 'equipment', text: `has ${things.length} things ticked. Keep it to ${EQUIPMENT_LIMITS.things}` } };
      }
      if (!equipment.data && !equipment.error) throw new Error('Your equipment is still being read. Try again in a moment.');
      const { classMinutes, periods, groupsPerSection, studentsPerGroup, budgetPerGroup } = typed;
      return {
        type: 'lab-draft',
        unitId: unitStillThere(typed.unitId, units),
        input: {
          unit: typed.unit,
          idea: typed.idea,
          classMinutes: toNumber(classMinutes),
          periods: toNumber(periods),
          groupsPerSection: toNumber(groupsPerSection),
          studentsPerGroup: toNumber(studentsPerGroup),
          equipment: things.map(({ name }) => name),
          budgetPerGroup: budgetPerGroup.trim() === '' ? null : toNumber(budgetPerGroup),
          notes: typed.notes,
        },
      };
    },
  });
  const { typed, set } = form;
  /** For a field of its own. */
  const field = (name: keyof typeof LAB_LIMITS) => ({
    field: name,
    value: typed[name],
    limit: LAB_LIMITS[name],
    onChange: (value: string) => set({ [name]: value }),
  });

  return (
    <AskForm form={form}>
      <UnitMenu typed={typed} units={units} set={set} />
      <UnitName value={typed.unit} limit={LAB_LIMITS.unit} onChange={(unit) => set({ unit })} />
      <AskField {...field('idea')} label="Idea" help="What the lab is about, or the question students answer." long />
      <div className="ask-line">
        <AskField {...field('classMinutes')} label="Minutes in a class" />
        <AskField {...field('periods')} label="Class periods" />
        <AskField {...field('groupsPerSection')} label="Groups in a class" />
        <AskField {...field('studentsPerGroup')} label="Students in a group" />
      </div>
      <ErrorText text={equipment.error} />
      <Equipment
        ticks={ticksOf(owned, typed.ticks, atFirst)}
        noneOwned={equipment.data !== undefined && owned.length === 0}
        newThing={typed.newThing}
        onTick={(tick) => set({ ticks: withTick(typed.ticks, tick) })}
        onType={(newThing) => set({ newThing })}
        onAdd={() => {
          const problem = problemWithNewThing(typed.newThing);
          if (problem) form.showProblem(problem);
          else set({ ticks: withNewThing(typed.ticks, typed.newThing), newThing: '' });
        }}
      />
      <AskField
        {...field('budgetPerGroup')}
        label="Most to spend on one group, in dollars"
        help="Leave it empty if you do not want to say."
      />
      <AskField {...field('notes')} label="Anything else" help="Such as what students know already." long />
    </AskForm>
  );
}

const blank = (unit: AskFormProps['unit']): LabTyped => ({
  unitId: unit?.id ?? null,
  unit: unit?.name ?? '',
  idea: '',
  classMinutes: '50',
  periods: '1',
  groupsPerSection: '8',
  studentsPerGroup: '4',
  budgetPerGroup: '',
  notes: '',
  ticks: [],
  newThing: '',
});

const typedFrom = ({ unitId, input }: NonNullable<AskFormProps<'lab-draft'>['ask']>): LabTyped => ({
  unitId,
  unit: input.unit,
  idea: input.idea,
  classMinutes: numberText(input.classMinutes),
  periods: numberText(input.periods),
  groupsPerSection: numberText(input.groupsPerSection),
  studentsPerGroup: numberText(input.studentsPerGroup),
  budgetPerGroup: input.budgetPerGroup === null ? '' : numberText(input.budgetPerGroup),
  notes: input.notes,
  ticks: input.equipment.map((name) => ({ name, ticked: true })),
  newThing: '',
});

function problemWithNewThing(newThing: string): FieldProblem | null {
  const text = newThing.trim() && problemWith(newThing, EQUIPMENT_LIMITS.name);
  return text ? { field: 'newThing', text } : null;
}

interface EquipmentProps {
  ticks: Tick[];
  noneOwned: boolean;
  newThing: string;
  onTick(tick: Tick): void;
  onType(newThing: string): void;
  onAdd(): void;
}

function Equipment({ ticks, noneOwned, newThing, onTick, onType, onAdd }: EquipmentProps) {
  const label = 'Equipment you have';
  const helpId = useId();
  const { errorId, error } = useFieldProblem('equipment', label);
  const addOnEnter = (event: KeyboardEvent) => {
    // In an empty field Enter does what it does in the other fields.
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || newThing.trim() === '') return;
    if (!(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    onAdd();
  };
  return (
    <fieldset
      className="ask-equipment"
      tabIndex={-1}
      data-field="equipment"
      aria-describedby={[helpId, errorId].filter(Boolean).join(' ')}
    >
      <legend>{label}</legend>
      <p className="help" id={helpId}>
        {noneOwned && 'You have not checked off any equipment in the lab kit yet. '}
        Claude plans the lab with what is ticked. If nothing is ticked, it picks common school equipment. Up to{' '}
        {EQUIPMENT_LIMITS.things} things.
      </p>
      {ticks.length > 0 && (
        <ul>
          {ticks.map(({ name, ticked }) => (
            <li key={name}>
              <label className="check">
                <input type="checkbox" checked={ticked} onChange={(event) => onTick({ name, ticked: event.target.checked })} />
                <span>{name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <ErrorText text={error} id={errorId} />
      <div className="ask-add" onKeyDown={addOnEnter}>
        <AskField label="Something else you have" field="newThing" value={newThing} limit={EQUIPMENT_LIMITS.name} onChange={onType} />
        <button type="button" onClick={onAdd}>
          Add
        </button>
      </div>
    </fieldset>
  );
}
