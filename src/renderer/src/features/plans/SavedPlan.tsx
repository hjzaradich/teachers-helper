import { useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { Plan } from '../../../../shared/contract/plans';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { focusHeading } from '../../focus-heading';
import { useAction } from '../../hooks/useAction';
import { useUnits } from '../../hooks/useUnits';
import { savedText } from '../../saved-text';
import { SelectField } from '../labs/fields';
import type { PlanChannels, useSavedPlan } from './useSavedPlan';
import './style.css';

// The pages of a saved outline and a saved question set, apart from what is in them.

/** The frame of the page. Without children, as for one that is gone, it has its name for a heading and the error. */
export function PlanPage({ name, error, children }: { name: string; error: string | null; children: ReactNode }) {
  return (
    <main className="screen plan">
      {children}
      {error && !children && (
        <h1 tabIndex={-1} ref={focusHeading}>
          {name}
        </h1>
      )}
      <ErrorText text={error} />
    </main>
  );
}

interface SavedPlanProps {
  channels: PlanChannels;
  plan: Plan<unknown>;
  editing: ReturnType<typeof useSavedPlan>;
  /** What uses the last complete version while an edit is unfinished, as in "Printing and slides use". */
  uses: string;
  /** Print buttons and links. */
  actions: ReactNode;
  /** The editor. */
  children: ReactNode;
}

export function SavedPlan({ channels, plan, editing, uses, actions, children }: SavedPlanProps) {
  const units = useUnits();
  return (
    <>
      <h1 tabIndex={-1} ref={focusHeading}>
        {plan.title}
      </h1>
      <p className="help">What you change here is saved as you type.</p>
      {units && units.length > 0 && (
        <div className="lab-editor plan-unit">
          <SelectField
            label="Unit"
            value={units.find(({ id }) => id === editing.unitId)?.id ?? ''}
            options={[{ value: '', label: 'No unit' }, ...units.map(({ id, label }) => ({ value: id, label }))]}
            onChange={(id) => editing.change({ unitId: id || null })}
          />
        </div>
      )}
      <div className="plan-actions">
        {actions}
        <DeletePlan channels={channels} plan={plan} />
      </div>
      {children}
      {/* Stays in sight, because the page is long. It is always there, because only a change inside it is read out. */}
      <div className="plan-state">
        <div role="status">
          {editing.missing && (
            <p>
              <strong>{editing.missing}</strong> Your changes are kept. {uses} the last complete version.
            </p>
          )}
        </div>
        <ErrorText text={editing.error && `What you typed last is not saved. ${editing.error}`} />
      </div>
    </>
  );
}

function DeletePlan({ channels, plan: { id, title, unitId } }: Pick<SavedPlanProps, 'channels' | 'plan'>) {
  const [asking, setAsking] = useState(false);
  const { error, run } = useAction();
  const navigate = useNavigate();
  const deleteButton = useRef<HTMLButtonElement>(null);

  const remove = () =>
    run(async () => {
      await invoke(`${channels}:delete`, { id });
      void navigate(unitId ? `/teaching/units/${unitId}` : '/teaching/units', { replace: true });
    });
  const keep = () => {
    setAsking(false);
    deleteButton.current?.focus();
  };

  return (
    <>
      <button type="button" ref={deleteButton} onClick={() => setAsking(true)}>
        Delete
      </button>
      {asking && (
        <Question
          text={`Delete “${title}”? You cannot get it back.`}
          yes="Delete it"
          no="Keep it"
          onYes={() => void remove()}
          onNo={keep}
        />
      )}
      <ErrorText text={error} />
    </>
  );
}

interface PrintPlanProps {
  /** What is printed, as in "the answers", if the page has more than one thing to print. */
  what?: string;
  editing: Pick<ReturnType<typeof useSavedPlan>, 'settled'>;
  print(to: 'printer' | 'file'): Promise<{ savedAs: string | null }>;
}

/** Prints what she has typed until now. */
export function PrintPlan({ what, editing, print }: PrintPlanProps) {
  const [saved, setSaved] = useState('');
  const { error, run } = useAction();

  const start = (to: 'printer' | 'file') =>
    run(async () => {
      setSaved('');
      try {
        await editing.settled();
      } catch {
        return 'Nothing was printed, because what you typed last is not saved.';
      }
      const { savedAs } = await print(to);
      if (savedAs !== null) setSaved(savedText(savedAs));
    });

  return (
    <>
      <button type="button" onClick={() => void start('printer')}>
        {what ? `Print ${what}` : 'Print'}
      </button>
      <button type="button" onClick={() => void start('file')}>
        {what ? `Save ${what} as PDF` : 'Save as PDF'}
      </button>
      <p className="help" role="status">
        {saved}
      </p>
      <ErrorText text={error} />
    </>
  );
}
