import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  amount,
  dilution,
  molar,
  percentVolume,
  percentWeight,
  type Batch,
  type DilutionUnit,
  type Recipe,
} from '../../../../shared/calc/solutions';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import './style.css';

const KINDS = [
  { id: 'dilution', label: 'Dilute a stock' },
  { id: 'weight', label: 'Percent by weight' },
  { id: 'volume', label: 'Percent by volume' },
  { id: 'molar', label: 'Molar solution' },
] as const;

type Kind = (typeof KINDS)[number]['id'];

// As typed, so that a blank field stays blank.
const EMPTY = {
  stock: '',
  target: '',
  weightPercent: '',
  volumePercent: '',
  molarity: '',
  gramsPerMole: '',
  mlPerGroup: '',
  groups: '',
  sections: '',
  sparePercent: '10',
};

type Values = typeof EMPTY;

interface Result {
  kind: Kind;
  /** A liquid is measured out and water goes with it, so the order matters if it is an acid. */
  pours: boolean;
  batch: Batch;
  all: Recipe;
  /** With no spare. Null if that little cannot be measured. */
  one: Recipe | null;
}

// Number() alone reads '' as 0, which would pass for a spare of nothing, and '0x10' as 16.
const numberIn = (text: string) => (/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(text.trim()) ? Number(text) : NaN);

const sentence = (thrown: unknown) => (thrown as Error).message;

function calculate(kind: Kind, unit: DilutionUnit, values: Values): Result {
  const number = (name: keyof Values) => numberIn(values[name]);
  const make = (batch: Batch): Recipe => {
    switch (kind) {
      case 'dilution':
        return dilution(number('stock'), number('target'), batch, unit);
      case 'weight':
        return percentWeight(number('weightPercent'), batch);
      case 'volume':
        return percentVolume(number('volumePercent'), batch);
      case 'molar':
        return molar(number('molarity'), number('gramsPerMole'), batch);
    }
  };
  const batch = {
    mlPerGroup: number('mlPerGroup'),
    groups: number('groups'),
    sections: number('sections'),
    sparePercent: number('sparePercent'),
  };
  const all = make(batch);
  let one: Recipe | null;
  try {
    one = make({ ...batch, groups: 1, sections: 1, sparePercent: 0 });
  } catch {
    one = null; // the numbers passed for everyone, so this is only too little to measure
  }
  const pours =
    (kind === 'dilution' && number('target') < number('stock')) ||
    (kind === 'volume' && number('volumePercent') < 100);
  return { kind, pours, batch, all, one };
}

export function Calculator() {
  const [kind, setKind] = useState<Kind>('dilution');
  const [unit, setUnit] = useState<'%' | 'M'>('%');
  const [values, setValues] = useState(EMPTY);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const field = (name: keyof Values) => ({
    type: 'text',
    inputMode: 'decimal' as const,
    value: values[name],
    onChange: (value: string) => setValues((current) => ({ ...current, [name]: value })),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      setResult(calculate(kind, unit, values));
      setError(null);
    } catch (thrown) {
      setResult(null);
      setError(sentence(thrown));
    }
  };

  // A recipe for other numbers than the ones on screen must not be left to read.
  const forget = () => {
    setResult(null);
    setError(null);
  };

  return (
    <main className="screen">
      <h1>Solution calculator</h1>
      <form className="calculator" onSubmit={submit} onChange={forget} noValidate>
        <fieldset>
          <legend>What to make</legend>
          {KINDS.map(({ id, label }) => (
            <label key={id}>
              <input type="radio" name="kind" checked={kind === id} onChange={() => setKind(id)} />
              {label}
            </label>
          ))}
        </fieldset>
        {kind === 'dilution' && (
          <>
            <fieldset>
              <legend>Strengths are in</legend>
              {(['%', 'M'] as const).map((each) => (
                <label key={each}>
                  <input type="radio" name="unit" checked={unit === each} onChange={() => setUnit(each)} />
                  {each}
                </label>
              ))}
            </fieldset>
            <div className="pair">
              <Field label={`Stock strength (${unit})`} {...field('stock')} />
              <Field label={`Strength you want (${unit})`} {...field('target')} />
            </div>
          </>
        )}
        {kind === 'weight' && <Field label="Percent (grams in 100 mL)" {...field('weightPercent')} />}
        {kind === 'volume' && <Field label="Percent of the volume that is the liquid" {...field('volumePercent')} />}
        {kind === 'molar' && (
          <div className="pair">
            <Field label="Molarity (M)" {...field('molarity')} />
            <Field label="Molar mass (grams per mole)" {...field('gramsPerMole')} />
          </div>
        )}
        <div className="pair">
          <Field label="mL for each group" {...field('mlPerGroup')} />
          <Field label="Groups in each section" {...field('groups')} />
          <Field label="Class sections" {...field('sections')} />
          <Field label="Spare, in percent" {...field('sparePercent')} />
        </div>
        <button className="primary">Show recipe</button>
      </form>
      <ErrorText text={error} />
      {/* Always here, so that a screen reader announces the recipe put in it. */}
      <div aria-live="polite">{result && <RecipeCard result={result} />}</div>
    </main>
  );
}

function RecipeCard({ result: { kind, pours, batch, all, one } }: { result: Result }) {
  const card = useRef<HTMLElement>(null);
  const headingId = useId();
  const groups = batch.groups * batch.sections;

  // In a small window the recipe starts below the fold.
  useEffect(() => {
    // Braces: this returns a promise here, which React would call as the cleanup.
    void card.current?.scrollIntoView({ block: 'nearest' });
  }, [all]);

  return (
    <section className="recipe" ref={card} aria-labelledby={headingId}>
      <h2 id={headingId}>Recipe</h2>
      <div className="warning">
        <p>
          <strong>Add acid to water, never water to acid.</strong>
        </p>
        {pours && kind === 'dilution' && (
          <p>If the stock is an acid, measure the water first, then pour the stock into it.</p>
        )}
        {pours && kind === 'volume' && (
          <p>
            If the liquid is an acid, put some of the water in the container first, pour the acid into it, then add water
            up to the final volume.
          </p>
        )}
      </div>
      <Amounts
        title={`For all groups: ${amount(all.totalMl, 'mL')}`}
        note={`${groups} ${groups === 1 ? 'group' : 'groups'}, with ${batch.sparePercent}% spare.`}
        recipe={all}
      />
      <Amounts
        // The volume is left out with the rest, for it may be too small to write.
        title={one ? `For one group: ${amount(one.totalMl, 'mL')}` : 'For one group'}
        note="With no spare."
        recipe={one}
      />
    </section>
  );
}

function Amounts({ title, note, recipe }: { title: string; note: string; recipe: Recipe | null }) {
  const headingId = useId();
  return (
    <>
      <h3 id={headingId}>{title}</h3>
      <p className="help">{note}</p>
      {recipe === null ? (
        <p>Too small to measure for one group. Make it for everyone at once.</p>
      ) : (
        <ol aria-labelledby={headingId}>
          {recipe.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      )}
    </>
  );
}
