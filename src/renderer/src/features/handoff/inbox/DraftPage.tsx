import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Draft } from '../../../../../shared/contract/handoff';
import { invoke, messageOf } from '../../../api';
import { showBanner } from '../../../components/Banners';
import { ErrorText } from '../../../components/ErrorText';
import { focusHeading } from '../../../focus-heading';
import { useAction } from '../../../hooks/useAction';
import { useQuery } from '../../../hooks/useQuery';
import { DraftViews } from '../DraftViews';
import './inbox.css';
import { oneClick } from './one-click';
import { SaveBeforeLeaving } from './SaveBeforeLeaving';
import { titleIn } from './title';
import { UnitMenu } from './UnitMenu';
import { useDraftEdit } from './useDraftEdit';

export function DraftPage() {
  const { id = '' } = useParams();
  const draft = useQuery('drafts:get', { id }, ['claude_draft', 'unit']);
  return (
    <main className="screen handoff-draft">
      <p className="back">
        <Link to="/claude-drafts">Back to Claude drafts</Link>
      </p>
      {draft.data && <DraftView key={id} draft={draft.data} />}
      {!draft.data && draft.error && (
        <h1 tabIndex={-1} ref={focusHeading}>
          Draft from Claude
        </h1>
      )}
      <ErrorText text={draft.error} />
    </main>
  );
}

function DraftView({ draft }: { draft: Draft }) {
  const { id, type, note, lookAt, state } = draft;
  const { View, approveLabel, needsUnit } = DraftViews[type];
  const { shown, change, saver, error: saveError } = useDraftEdit(draft);
  const unit = useUnitOf(draft);
  const { error, run } = useAction();
  const heading = useRef<HTMLHeadingElement>(null);
  const menu = useRef<HTMLSelectElement>(null);
  const focusTitle = () => heading.current?.focus();
  useEffect(focusTitle, []);
  const waiting = state === 'waiting';
  const waitingLab = waiting && type === 'lab-draft';
  const navigate = useNavigate();
  const gone = useIsGone();

  /** Everything on the page is saved before this goes ahead. */
  const decide = (decision: 'approve' | 'approveAndEdit' | 'discard') =>
    run(async () => {
      try {
        await Promise.all([saver.settle(), unit.settle()]);
      } catch {
        return 'Nothing was done, because your last change could not be saved. Try again.';
      }
      if (decision === 'discard') await invoke('drafts:discard', { id });
      else {
        const { becameId } = await invoke('drafts:approve', { id });
        // She may have gone somewhere else in the meantime.
        if (decision === 'approveAndEdit' && !gone.current) return void navigate(`/teaching/labs/${becameId}/edit`);
      }
      focusTitle(); // the buttons go, and focus would go with them
    });
  const approve = (how: 'approve' | 'approveAndEdit') => {
    if (!needsUnit || unit.value !== null) return void decide(how);
    unit.setError('Which unit is this for? Choose one first.');
    menu.current?.focus();
  };
  const bringBack = () =>
    run(async () => {
      await invoke('drafts:bringBack', { id });
      focusTitle();
    });

  return (
    <>
      <h1 tabIndex={-1} ref={heading}>
        {titleIn(shown.content).trim() || draft.title}
      </h1>
      <p role="status" className={waiting ? 'draft' : 'handoff-state'}>
        <StateOf draft={draft} />
      </p>
      {waitingLab && (
        <p>It arrives unverified. Its handout will not print until you have read it and done the safety check.</p>
      )}
      {waiting ? (
        <UnitMenu draft={draft} value={unit.value} error={unit.error} menu={menu} onChange={unit.choose} />
      ) : (
        draft.unitName && <p className="help">Unit: {draft.unitName}</p>
      )}
      {note && (
        <Part title="Claude's note">
          <p className="handoff-written">{note}</p>
        </Part>
      )}
      {lookAt.length > 0 && (
        <Part title="Look at these first">
          <ul className="handoff-look">
            {lookAt.map((sentence, i) => (
              <li key={i}>{sentence}</li>
            ))}
          </ul>
        </Part>
      )}
      <View
        {...shown}
        input={draft.input}
        unitId={draft.unitId}
        becameId={draft.becameId}
        onChange={waiting ? change : null}
      />
      <div className="handoff-bar">
        {saveError && <ErrorText text={`What you typed last is not saved yet. ${saveError}`} />}
        <ErrorText text={error} />
        <SaveBeforeLeaving saver={saver} onStay={focusTitle} />
        {waiting && (
          <div className="actions">
            <button type="button" onClick={oneClick(() => decide('discard'))}>
              Discard
            </button>
            {waitingLab && (
              <button type="button" onClick={oneClick(() => approve('approveAndEdit'))}>
                Add and edit
              </button>
            )}
            <button type="button" className="primary" onClick={oneClick(() => approve('approve'))}>
              {approveLabel}
            </button>
          </div>
        )}
        {state === 'discarded' && (
          <div className="actions">
            <button type="button" onClick={oneClick(bringBack)}>
              Bring it back
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/** The unit in the menu. A choice is saved at once, and undone in the menu if that fails. */
function useUnitOf({ id, unitId }: Draft) {
  // What she just chose, shown until the draft says the same.
  const [chosen, setChosen] = useState<{ unitId: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const newest = useRef<Promise<unknown>>(Promise.resolve());
  if (chosen?.unitId === unitId) setChosen(null);
  const gone = useIsGone();

  const choose = (next: string | null) => {
    setChosen({ unitId: next });
    setError(null);
    const saving = invoke('drafts:setUnit', { id, unitId: next });
    newest.current = saving;
    saving.catch((thrown: unknown) => {
      if (newest.current !== saving) return;
      // No menu is left to say it, so the top of the screen does.
      if (gone.current) return showBanner('draft-unit', `The unit you chose last was not saved. ${messageOf(thrown)}`);
      newest.current = Promise.resolve(); // the menu shows what is stored again
      setChosen(null);
      setError(messageOf(thrown));
    });
  };
  return { value: chosen ? chosen.unitId : unitId, error, setError, choose, settle: () => newest.current };
}

/** True in `current` once the page is no longer there. */
function useIsGone() {
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => void (gone.current = true);
  }, []);
  return gone;
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

function StateOf({ draft: { type, state, newerId, becameId } }: { draft: Draft }) {
  if (state === 'waiting') return 'Draft from Claude. Check it before you use it.';
  if (state === 'discarded') return 'You discarded this draft.';
  if (state === 'replaced') {
    return (
      <>
        Claude has sent a newer version of this draft.{' '}
        {newerId && <Link to={`/claude-drafts/${newerId}`}>Go to the newer version</Link>}
      </>
    );
  }
  return (
    <>
      You approved this draft.{' '}
      {type in BECAME && becameId && <WayOn type={type as keyof typeof BECAME} id={becameId} />}
    </>
  );
}

/** What an approved draft became and where that is. Slides are not here, because their view offers the file. */
const BECAME = {
  'rubric-draft': {
    list: 'rubrics:list',
    table: 'rubric',
    address: '/grading/rubrics',
    go: 'Go to the rubric',
    gone: 'That rubric is no longer there.',
  },
  'lab-draft': { list: 'labs:list', table: 'lab', address: '/teaching/labs', go: 'Go to the lab', gone: 'That lab is no longer there.' },
  'lesson-outline': {
    list: 'outlines:list',
    table: 'lesson_outline',
    address: '/teaching/outlines',
    go: 'Go to the outline',
    gone: 'That outline is no longer there.',
  },
  'question-set': {
    list: 'questions:list',
    table: 'question_set',
    address: '/teaching/questions',
    go: 'Go to the questions',
    gone: 'That question set is no longer there.',
  },
} as const;

/** The link stays if it cannot be found out whether she has deleted it. */
function WayOn({ type, id }: { type: keyof typeof BECAME; id: string }) {
  const { list, table, address, go, gone } = BECAME[type];
  const all = useQuery(list, undefined, [table]).data;
  if (all && !all.some((one) => one.id === id)) return gone;
  return <Link to={`${address}/${id}`}>{go}</Link>;
}
