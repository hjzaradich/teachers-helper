import { Link } from 'react-router';
import type { PlanInfo, PlansInvoke } from '../../../../../shared/contract/plans';
import { toNumber } from '../../../../../shared/labs/draft';
import { numberText } from '../../../../../shared/labs/words';
import { ErrorText } from '../../../components/ErrorText';
import { useQuery } from '../../../hooks/useQuery';
import { AskForm, UnitMenu, unitStillThere } from './AskForm';
import { AskField, AskSelect } from './fields';
import { firstProblem, SLIDE_LIMITS } from './limits';
import { useAskForm, type AskFormProps, type AskUnit, type UnitTyped } from './useAskForm';

interface SlidesTyped extends UnitTyped {
  /** Empty until she has chosen one. */
  outlineId: string;
  /** Counted from 1, or empty for all of them. */
  day: string;
  maxSlides: string;
  notes: string;
}

/** Waits for the outlines, because the form starts with the unit of the one she came from. */
export function SlidesForm(props: AskFormProps<'slide-deck'>) {
  const { data, error } = useQuery('outlines:list', undefined, ['lesson_outline', 'unit']);
  return data ? <Fields {...props} outlines={data} /> : <ErrorText text={error} />;
}

function Fields({ outlines, ...props }: AskFormProps<'slide-deck'> & { outlines: PlanInfo[] }) {
  const { ask, unit, units, outlineId } = props;
  const find = (id: string) => outlines.find((outline) => outline.id === id);
  /** Her choice of an outline, with what follows from it: its unit if it has one, and no day, which was one of another outline. */
  const choose = (id: string, unitId: string | null) => ({ outlineId: id, day: '', unitId: find(id)?.unitId ?? unitId });

  const form = useAskForm<SlidesTyped>({
    type: 'slide-deck',
    props,
    start: () => (ask ? typedFrom(ask) : { ...choose(outlineId ?? '', unit?.id ?? null), maxSlides: '', notes: '' }),
    arrive: (typed) => {
      if (outlineId !== null) return outlineId === typed.outlineId ? typed : { ...typed, ...choose(outlineId, unit?.id ?? typed.unitId) };
      return unit && unit.id !== typed.unitId ? { ...typed, ...choose('', unit.id) } : typed;
    },
    read: (typed) => {
      if (typed.outlineId === '') return { problem: { field: 'outline', text: 'is not chosen yet' } };
      if (!find(typed.outlineId)) return { problem: { field: 'outline', text: 'is no longer there. Choose another one' } };
      // While the outline is still being read, the main process tells.
      if (outline && Number(typed.day) > outline.content.days.length) {
        return { problem: { field: 'day', text: 'is a day that the outline no longer has. Choose another one' } };
      }
      const problem = firstProblem(typed, SLIDE_LIMITS);
      if (problem) return { problem };
      return {
        type: 'slide-deck',
        unitId: unitStillThere(typed.unitId, units),
        outlineId: typed.outlineId,
        day: typed.day === '' ? null : Number(typed.day),
        maxSlides: typed.maxSlides.trim() === '' ? null : toNumber(typed.maxSlides),
        notes: typed.notes,
      };
    },
  });
  const { typed, set } = form;
  const isThere = find(typed.outlineId) !== undefined;
  // Without a choice there is none to read, and the answer that it is not there is of no interest.
  const { data, error } = useQuery('outlines:get', { id: typed.outlineId || 'none' }, ['lesson_outline']);
  const outline = isThere ? data : undefined;
  /** For a field of its own. */
  const field = (name: keyof typeof SLIDE_LIMITS) => ({
    field: name,
    value: typed[name],
    limit: SLIDE_LIMITS[name],
    onChange: (value: string) => set({ [name]: value }),
  });

  if (outlines.length === 0) return <NoOutline gone={typed.outlineId !== ''} unitId={unitStillThere(typed.unitId, units)} />;
  return (
    <AskForm form={form}>
      <OutlineMenu
        // Those of the unit that she came from come first.
        outlines={unit ? [...outlines.filter(({ unitId }) => unitId === unit.id), ...outlines.filter(({ unitId }) => unitId !== unit.id)] : outlines}
        units={units}
        value={typed.outlineId}
        unfinished={outline !== undefined && outline.unfinished !== null}
        changing={form.changing}
        onChange={(id) => set(choose(id, typed.unitId))}
      />
      {isThere && (
        <>
          <ErrorText text={error} />
          <DayMenu outline={outline} value={typed.day} onChange={(day) => set({ day })} />
        </>
      )}
      <UnitMenu typed={typed} units={units} set={set} />
      <AskField {...field('maxSlides')} label="Most slides" help="Leave it empty if you do not want to say." />
      <AskField {...field('notes')} label="Anything else" help="Such as what you want on the slides, or left out." long />
    </AskForm>
  );
}

const typedFrom = ({ unitId, outlineId, day, maxSlides, notes }: NonNullable<AskFormProps<'slide-deck'>['ask']>): SlidesTyped => ({
  unitId,
  outlineId,
  day: day === null ? '' : String(day),
  maxSlides: maxSlides === null ? '' : numberText(maxSlides),
  notes,
});

/** Slides need an outline, so without any there is no form. */
function NoOutline({ gone, unitId }: { gone: boolean; unitId: string | null }) {
  const unit = unitId === null ? '' : `?${new URLSearchParams({ unit: unitId })}`;
  return (
    <div className="ask-form">
      <p>
        {gone
          ? 'The outline that you chose is no longer there, and you have no other one.'
          : 'You have no lesson outline yet, and slides are made from one.'}{' '}
        Ask Claude for an outline first. Once you have approved it, you can ask for slides here.
      </p>
      <Link to={`/claude-drafts/ask/lesson-outline${unit}`}>Ask Claude for a lesson outline</Link>
    </div>
  );
}

interface OutlineMenuProps {
  outlines: PlanInfo[];
  units: AskUnit[] | undefined;
  value: string;
  /** The chosen one has an edit that does not go. */
  unfinished: boolean;
  changing: boolean;
  onChange(id: string): void;
}

function OutlineMenu({ outlines, units, value, unfinished, changing, onChange }: OutlineMenuProps) {
  const label = ({ title, unitId }: PlanInfo) => {
    const unit = units?.find(({ id }) => id === unitId);
    return unit ? `${title} (${unit.label})` : title;
  };
  const options = [{ value: '', label: 'Choose an outline' }, ...outlines.map((outline) => ({ value: outline.id, label: label(outline) }))];
  const isGone = !options.some((option) => option.value === value);
  // Without this, the menu would show another one as if she had chosen that.
  if (isGone) options.push({ value, label: 'An outline that is no longer there' });
  return (
    <AskSelect
      label="Lesson outline"
      field="outline"
      about={
        isGone
          ? 'The outline that you chose is no longer there. Choose another one.'
          : unfinished && 'This outline has an edit that is not finished. Claude gets the last whole version.'
      }
      help={`Claude gets it as it is when you ${changing ? 'save the change' : 'add this request'}.`}
      {...{ value, options, onChange }}
    />
  );
}

interface DayMenuProps {
  /** Undefined while it is read. */
  outline: PlansInvoke['outlines:get'][1] | undefined;
  value: string;
  onChange(day: string): void;
}

function DayMenu({ outline, value, onChange }: DayMenuProps) {
  const days = (outline?.content.days ?? []).map(({ title }, i) => {
    const name = `Day ${i + 1}`;
    // Many a title says it already.
    return { value: String(i + 1), label: new RegExp(`^${name}\\b`, 'i').test(title) ? title : `${name}: ${title}` };
  });
  const options = [{ value: '', label: 'All days' }, ...days];
  // While the outline is read, or if it has fewer days than it had.
  const isMissing = !options.some((option) => option.value === value);
  if (isMissing) options.push({ value, label: `Day ${value}` });
  return (
    <AskSelect
      label="Slides for"
      field="day"
      about={isMissing && outline && `The outline has no day ${value} any more. Choose the day again.`}
      {...{ value, options, onChange }}
    />
  );
}
