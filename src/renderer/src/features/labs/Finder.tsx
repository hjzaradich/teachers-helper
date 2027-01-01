import { useId, useRef } from 'react';
import { Link } from 'react-router';
import type { LabsInvoke, LabSummary } from '../../../../shared/contract/labs';
import { toNumber } from '../../../../shared/labs/draft';
import { byName, distinctNames, findLabs, sameName } from '../../../../shared/labs/find';
import { costText, DRAFT_NOTE, periodsText, SAFETY_STEPS } from '../../../../shared/labs/words';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { useUnits } from '../../hooks/useUnits';
import { SelectField } from './fields';

/** What she has chosen and typed. An empty text means any. */
export interface Filters {
  unitId: string;
  topic: string;
  periods: string;
  cost: string;
  onlyOwned: boolean;
}

export const NO_FILTERS: Filters = { unitId: '', topic: '', periods: '', cost: '', onlyOwned: false };

const ANY = { value: '', label: 'Any' };

interface FinderProps {
  labs: LabSummary[];
  /** Undefined if it could not be read. */
  equipment: LabsInvoke['labs:equipment'][1] | undefined;
  filters: Filters;
  onChange(filters: Filters): void;
}

/** The filters, and the labs that fit them. */
export function Finder({ labs, equipment, filters, onChange }: FinderProps) {
  const controls = useRef<HTMLDivElement>(null);
  const costErrorId = useId();
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });

  const topics = distinctNames(labs.map((lab) => lab.topic)).sort(byName);
  const lengths = [...new Set(labs.map((lab) => lab.periods.min))].sort((a, b) => a - b);

  // A choice can go while she is away, when a lab is edited or deleted. It must not go on filtering unseen.
  const unitId = labs.some((lab) => lab.unitId === filters.unitId) ? filters.unitId : '';
  const topic = topics.find((each) => sameName(each, filters.topic)) ?? '';
  const periods = lengths.some((length) => String(length) === filters.periods) ? filters.periods : '';
  const typedCost = filters.cost.trim();
  const maxCost = typedCost === '' ? undefined : toNumber(typedCost);
  const costIsWrong = maxCost !== undefined && !(maxCost >= 0);

  const owned = new Set(equipment?.filter((item) => item.owned).map(({ name }) => name));
  const nothingTicked = equipment !== undefined && owned.size === 0;
  const found = findLabs(labs, {
    unitId: unitId || undefined,
    topic: topic || undefined,
    maxPeriods: periods ? Number(periods) : undefined,
    maxCost: costIsWrong ? undefined : maxCost,
    owned,
    onlyOwned: filters.onlyOwned,
  });
  const filtering = Boolean(unitId || topic || periods || typedCost || filters.onlyOwned);

  const clear = () => {
    onChange(NO_FILTERS);
    // The button goes away with the filters.
    controls.current?.querySelector<HTMLElement>('select, input')?.focus();
  };

  return (
    <>
      <div className="lab-finder" role="search" aria-label="Find a lab" ref={controls}>
        <div className="lab-line">
          {labs.some((lab) => lab.unitId !== null) && (
            <UnitFilter labs={labs} value={unitId} onChange={(next) => set({ unitId: next })} />
          )}
          {topics.length > 0 && (
            <SelectField
              label="Topic"
              value={topic}
              options={[ANY, ...topics.map((each) => ({ value: each, label: each }))]}
              onChange={(next) => set({ topic: next })}
            />
          )}
          <SelectField
            label="Class periods"
            value={periods}
            options={[
              ANY,
              ...lengths.map((length) => ({ value: String(length), label: length === 1 ? '1' : `${length} or fewer` })),
            ]}
            onChange={(next) => set({ periods: next })}
          />
          <div className="lab-number">
            <Field
              type="text"
              inputMode="decimal"
              label="Cost per group, up to"
              help="In dollars."
              errorId={costIsWrong ? costErrorId : undefined}
              value={filters.cost}
              onChange={(cost) => set({ cost })}
            />
          </div>
        </div>
        <ErrorText text={costIsWrong ? 'Type an amount in dollars, such as 2.50.' : null} id={costErrorId} />
        <label className="check">
          <input
            type="checkbox"
            checked={filters.onlyOwned}
            onChange={(event) => set({ onlyOwned: event.target.checked })}
          />
          Only labs I have the equipment for
        </label>
      </div>
      <div className="lab-found">
        {/* Always there, because only a change inside it is read out. */}
        <p role="status">{filtering && foundText(found.length, labs.length, filters.onlyOwned && nothingTicked)}</p>
        {filtering && (
          <button type="button" onClick={clear}>
            Clear filters
          </button>
        )}
      </div>
      {found.length > 0 && (
        <ul className="labs">
          {found.map(({ lab, missing }) => (
            // Before she has ticked anything, every lab would name everything it uses.
            <LabItem key={lab.id} lab={lab} missing={owned.size > 0 ? missing : []} />
          ))}
        </ul>
      )}
    </>
  );
}

function foundText(found: number, all: number, nothingTicked: boolean): string {
  if (found > 0) return `${found} of ${all} labs`;
  return nothingTicked
    ? 'You have not checked off any equipment yet. Choose Equipment to do that.'
    : 'No lab fits these filters.';
}

function UnitFilter({ labs, value, onChange }: { labs: LabSummary[]; value: string; onChange(unitId: string): void }) {
  const units = useUnits();
  const names = new Map<string, string>();
  for (const { unitId, unitName } of labs) {
    if (unitId !== null) names.set(unitId, units?.find(({ id }) => id === unitId)?.label ?? unitName ?? '');
  }
  const options = [...names].map(([id, label]) => ({ value: id, label })).sort((a, b) => byName(a.label, b.label));
  return <SelectField label="Unit" value={value} options={[ANY, ...options]} onChange={onChange} />;
}

function LabItem({ lab, missing }: { lab: LabSummary; missing: string[] }) {
  const cost = lab.costPerGroup === null ? 'cost not known' : `${costText(lab.costPerGroup)} per group`;
  const facts = [lab.topic, periodsText(lab.periods), cost, lab.unitName].filter(Boolean);
  return (
    <li>
      <h2>
        <Link to={`/teaching/labs/${lab.id}`}>{lab.title}</Link>
      </h2>
      {lab.drivingQuestion && <p>{lab.drivingQuestion}</p>}
      <p className="lab-quiet">{facts.join(' · ')}</p>
      {missing.length > 0 && <p className="lab-quiet">Equipment you have not checked off: {missing.join(' · ')}</p>}
      {!lab.verified && <p className="draft">{DRAFT_NOTE}</p>}
      {lab.safetyDone < SAFETY_STEPS.length && (
        <p className="lab-quiet">
          Safety check {lab.safetyDone} of {SAFETY_STEPS.length}
        </p>
      )}
    </li>
  );
}
