import './no-eval';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router';
import { LAB_UNITS, type LabContent } from '../../../../shared/content-formats';
import type { KeptLabEdit, Lab, LabEdit } from '../../../../shared/contract/labs';
import { blankLab, labRecordSchema } from '../../../../shared/lab-record';
import { restartsSafetyCheck } from '../../../../shared/labs/changes';
import { fromDraft, problemIn, toDraft, type LabDraft, type Problem } from '../../../../shared/labs/draft';
import { sameDraft } from '../../../../shared/labs/edit';
import { PER_TEXT, TEACHER_HELP } from '../../../../shared/labs/words';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useKeptEdit } from '../../hooks/useKeptEdit';
import { useQuery } from '../../hooks/useQuery';
import { useUnits } from '../../hooks/useUnits';
import { ProblemContext, SelectField, TextArea, TextField } from './fields';
import type { JustSaved } from './LabPage';
import { listOf, Rows } from './Rows';
import { BroughtBack } from './Unfinished';

type Item<Key extends 'equipment' | 'materials' | 'dataTables' | 'analysisQuestions' | 'hazards' | 'prepSteps'> =
  LabDraft[Key][number];

const BLANK_EQUIPMENT: Item<'equipment'> = { name: '', perGroup: '1', note: '' };
const BLANK_MATERIAL: Item<'materials'> = { name: '', amount: '1', unit: 'each', per: 'group', sds: false, note: '' };
const BLANK_TABLE: Item<'dataTables'> = { title: '', columns: [], rows: [] };
const BLANK_QUESTION: Item<'analysisQuestions'> = { question: '', answer: '' };
const BLANK_HAZARD: Item<'hazards'> = { hazard: '', precaution: '' };
const BLANK_PREP_STEP: Item<'prepSteps'> = { text: '', daysBefore: '0' };

const NOT_KEPT = 'What you type is not being kept at the moment. Save your changes so that you do not lose them.';

const UNIT_OPTIONS = LAB_UNITS.map((unit) => ({ value: unit, label: unit }));
const PER_OPTIONS = (['group', 'section', 'run'] as const).map((per) => ({ value: per, label: PER_TEXT[per] }));

export function NewLab() {
  return <EditorWithEdit lab={null} />;
}

export function EditLab() {
  const { id = '' } = useParams();
  const lab = useQuery('labs:get', { id }, ['lab', 'lab_safety', 'unit']);
  if (lab.data) return <EditorWithEdit key={id} lab={lab.data} />;
  return (
    <main className="screen">
      {lab.error && <h1>Edit lab</h1>}
      <ErrorText text={lab.error} />
    </main>
  );
}

/** Waits until it is known if there is an edit to bring back, which must not replace what she types. */
function EditorWithEdit({ lab }: { lab: Lab | null }) {
  const kept = useQuery('labs:getEdit', { id: lab?.id ?? null }, []);
  const [discarded, setDiscarded] = useState(0);
  if (kept.data !== undefined) {
    return (
      <Editor
        key={discarded}
        lab={lab}
        kept={discarded > 0 ? null : kept.data}
        onDiscarded={() => setDiscarded(discarded + 1)}
      />
    );
  }
  return (
    <main className="screen">
      {kept.error && <h1>{lab ? 'Edit lab' : 'New lab'}</h1>}
      <ErrorText text={kept.error} />
    </main>
  );
}

interface EditorProps {
  /** Null for a new one. */
  lab: Lab | null;
  /** What she typed before and did not save. */
  kept: KeptLabEdit | null;
  onDiscarded(): void;
}

/** What she types stays when the lab is read again. */
function Editor({ lab, kept, onDiscarded }: EditorProps) {
  const [first] = useState(() => toDraft(lab?.content ?? blankLab('')));
  const [draft, setDraft] = useState(kept?.draft ?? first);
  const units = useUnits();
  // Undefined until she picks one.
  const [pickedUnit, setPickedUnit] = useState(kept?.pickedUnit);
  const [problem, setProblem] = useState<Problem | null>(null);
  const { error, run } = useAction();
  const navigate = useNavigate();
  const startsOverId = useId();
  const broughtBackId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const screen = useRef<HTMLElement>(null);
  const saved = useRef(false);

  // A unit can go while she is typing. The lab then stays where it is. While the units cannot be
  // listed, her pick counts, and the main process refuses one that is gone.
  const pickIsGone = typeof pickedUnit === 'string' && units?.every(({ id }) => id !== pickedUnit);
  const savedUnit = lab?.unitId ?? null;
  const unitId = pickedUnit === undefined || pickIsGone ? savedUnit : pickedUnit;
  const changed = unitId !== savedUnit || !sameDraft(draft, first);

  const [broughtBack, setBroughtBack] = useState(kept);
  // Once she has undone all of it, there is nothing left of it.
  if (broughtBack && !changed) setBroughtBack(null);
  const from = broughtBack?.from ?? first;
  const edit = useMemo<LabEdit>(() => ({ draft, pickedUnit, from }), [draft, pickedUnit, from]);
  const id = lab?.id ?? null;
  const keeping = useKeptEdit({
    edit,
    changed,
    wasKept: kept !== null,
    keep: useCallback((edit: LabEdit) => invoke('labs:keepEdit', { id, edit }), [id]),
    drop: useCallback(() => invoke('labs:dropEdit', { id }), [id]),
  });
  useEffect(() => {
    if (kept) heading.current?.focus();
  }, [kept]);

  // Only to say so beforehand: the main process decides when she saves.
  const startsOver =
    lab !== null && Object.values(lab.safety).some(Boolean) && restartsSafetyCheck(lab.content, fromDraft(draft));

  const blocker = useBlocker(useCallback(() => changed && !saved.current, [changed]));

  useEffect(() => {
    if (problem) screen.current?.querySelector<HTMLElement>(`[data-path="${problem.path}"]`)?.focus();
  }, [problem]);

  const set =
    <Key extends keyof LabDraft>(key: Key) =>
    (value: LabDraft[Key]) => {
      setProblem(null);
      setDraft((before) => ({ ...before, [key]: value }));
    };

  const withoutKeeping = async <T,>(step: () => Promise<T>): Promise<T> => {
    keeping.hold();
    try {
      return await step();
    } catch (thrown) {
      keeping.release();
      throw thrown;
    }
  };

  /** Keeps what she typed while the lab was being saved, as an edit of the saved lab. */
  const carryOver = async (id: string, content: LabContent): Promise<JustSaved['typedSince']> => {
    const isMore = (newest: LabEdit) => newest.pickedUnit !== pickedUnit || !sameDraft(newest.draft, draft);
    let carried = edit;
    try {
      while (!keeping.hasEnded() && keeping.newestEdit() !== carried && isMore(keeping.newestEdit())) {
        carried = keeping.newestEdit();
        const asSaved = toDraft(labRecordSchema.parse(content));
        await invoke('labs:keepEdit', { id, edit: { ...carried, from: asSaved } });
      }
    } catch {
      return 'lost';
    }
    return carried === edit ? null : 'kept';
  };

  const save = () =>
    run(async () => {
      const content = fromDraft(draft);
      const found = problemIn(content);
      setProblem(found);
      if (found) return;
      const { id, safetyReset, runsKeepOldPrep } = await withoutKeeping(() =>
        invoke('labs:save', { id: lab?.id ?? null, content, unitId }),
      );
      saved.current = true;
      const typedSince = await carryOver(id, content);
      // She may have gone somewhere else in the meantime.
      if (keeping.hasEnded()) return;
      const state: JustSaved = { safetyStartsOver: safetyReset, runsKeepOldPrep, typedSince };
      void navigate(`/teaching/labs/${id}`, { replace: true, state });
    });

  const discard = () =>
    run(async () => {
      await withoutKeeping(keeping.drop);
      onDiscarded();
    });

  const leave = () => {
    keeping.leave();
    blocker.proceed?.();
  };

  const cancel = () => void navigate(lab ? `/teaching/labs/${lab.id}` : '/teaching/labs', { replace: true });

  // Where to go on after she has been asked and stays.
  const lastFocused = useRef<HTMLElement>(null);
  const noteFocus = (event: FocusEvent<HTMLElement>) => {
    if (!event.target.closest('[role="alertdialog"]')) lastFocused.current = event.target;
  };
  const stay = () => {
    blocker.reset?.();
    lastFocused.current?.focus();
  };

  return (
    <ProblemContext value={problem}>
      <main className="screen lab-editor" ref={screen} onFocus={noteFocus}>
        <h1 ref={heading} tabIndex={-1} aria-describedby={broughtBack ? broughtBackId : undefined}>
          {lab ? 'Edit lab' : 'New lab'}
        </h1>
        {broughtBack && (
          <BroughtBack
            textId={broughtBackId}
            keptAt={broughtBack.keptAt}
            isNew={lab === null}
            labChanged={lab !== null && !sameDraft(from, first)}
            onDiscard={() => void discard()}
          />
        )}
        <p className="help">You can save a lab before it is finished. Only the title is needed.</p>

        <Section title="About this lab">
          <TextField path="title" label="Title" value={draft.title} onChange={set('title')} autoFocus={!kept} />
          <div className="lab-line">
            <TextField path="topic" label="Topic" value={draft.topic} onChange={set('topic')} />
            {units && units.length > 0 && (
              <SelectField
                label="Unit"
                value={unitId ?? ''}
                options={[{ value: '', label: 'No unit' }, ...units.map(({ id, label }) => ({ value: id, label }))]}
                onChange={(id) => setPickedUnit(id || null)}
              />
            )}
          </div>
          <TextArea
            path="drivingQuestion"
            label="Driving question"
            value={draft.drivingQuestion}
            onChange={set('drivingQuestion')}
          />
          <TextArea path="summary" label="What students do" value={draft.summary} onChange={set('summary')} />
          <div className="lab-line">
            <TextField
              number
              path="periods.min"
              label="Fewest class periods"
              value={draft.periods.min}
              onChange={(min) => set('periods')({ ...draft.periods, min })}
            />
            <TextField
              number
              path="periods.max"
              label="Most class periods"
              value={draft.periods.max}
              onChange={(max) => set('periods')({ ...draft.periods, max })}
            />
            <TextField
              number
              path="studentsPerGroup"
              label="Students per group"
              value={draft.studentsPerGroup}
              onChange={set('studentsPerGroup')}
            />
            <TextField
              number
              path="costPerGroup"
              label="Cost per group, in dollars"
              help="Leave it empty if you do not know."
              value={draft.costPerGroup}
              onChange={set('costPerGroup')}
            />
          </div>
        </Section>

        <Section title="Equipment" help={`Things that are used again, such as a balance. ${TEACHER_HELP}`}>
          <Rows
            {...listOf(draft.equipment, set('equipment'), BLANK_EQUIPMENT)}
            name="Equipment"
            path="equipment"
            max={40}
          >
            {(item, { change, path }) => (
              <>
                <div className="lab-line">
                  <TextField
                    path={`${path}.name`}
                    label="Name"
                    value={item.name}
                    onChange={(name) => change({ ...item, name })}
                  />
                  <TextField
                    number
                    path={`${path}.perGroup`}
                    label="How many per group"
                    help="0.5 if two groups share one."
                    value={item.perGroup}
                    onChange={(perGroup) => change({ ...item, perGroup })}
                  />
                </div>
                <TextArea
                  path={`${path}.note`}
                  label="Note"
                  value={item.note}
                  onChange={(note) => change({ ...item, note })}
                />
              </>
            )}
          </Rows>
        </Section>

        <Section title="Materials" help={`Things that are used up. ${TEACHER_HELP}`}>
          <Rows {...listOf(draft.materials, set('materials'), BLANK_MATERIAL)} name="Material" path="materials" max={60}>
            {(item, { change, path }) => <MaterialFields item={item} change={change} path={path} />}
          </Rows>
        </Section>

        <Section title="Procedure" help="The same lab in three versions.">
          <ProcedureFields level="full" legend="Full procedure" draft={draft} onChange={set('procedures')} />
          <ProcedureFields level="questionOnly" legend="Question only" draft={draft} onChange={set('procedures')} />
          <ProcedureFields level="studentDesigned" legend="Student-designed" draft={draft} onChange={set('procedures')} />
        </Section>

        <Section title="Data tables">
          <Rows {...listOf(draft.dataTables, set('dataTables'), BLANK_TABLE)} name="Data table" path="dataTables" max={4}>
            {(table, { change, path }) => <TableFields table={table} change={change} path={path} />}
          </Rows>
        </Section>

        <Section title="Analysis questions">
          <Rows
            {...listOf(draft.analysisQuestions, set('analysisQuestions'), BLANK_QUESTION)}
            name="Question"
            path="analysisQuestions"
            max={20}
          >
            {(item, { change, path }) => (
              <>
                <TextArea
                  path={`${path}.question`}
                  label="Question"
                  value={item.question}
                  onChange={(question) => change({ ...item, question })}
                />
                <TextArea
                  path={`${path}.answer`}
                  label="Answer, for you only"
                  value={item.answer}
                  onChange={(answer) => change({ ...item, answer })}
                />
              </>
            )}
          </Rows>
        </Section>

        <Section title="Hazards">
          <Rows {...listOf(draft.hazards, set('hazards'), BLANK_HAZARD)} name="Hazard" path="hazards" max={30}>
            {(item, { change, path }) => (
              <>
                <TextArea
                  path={`${path}.hazard`}
                  label="What could go wrong"
                  value={item.hazard}
                  onChange={(hazard) => change({ ...item, hazard })}
                />
                <TextArea
                  path={`${path}.precaution`}
                  label="What students do about it"
                  value={item.precaution}
                  onChange={(precaution) => change({ ...item, precaution })}
                />
              </>
            )}
          </Rows>
        </Section>

        <Section title="Prep steps" help="What you do before the lab.">
          <Rows {...listOf(draft.prepSteps, set('prepSteps'), BLANK_PREP_STEP)} name="Prep step" path="prepSteps" max={40}>
            {(item, { change, path }) => (
              <>
                <TextArea
                  path={`${path}.text`}
                  label="What to do"
                  value={item.text}
                  onChange={(text) => change({ ...item, text })}
                />
                <TextField
                  number
                  path={`${path}.daysBefore`}
                  label="Days before the lab"
                  help="0 is the day itself."
                  value={item.daysBefore}
                  onChange={(daysBefore) => change({ ...item, daysBefore })}
                />
              </>
            )}
          </Rows>
        </Section>

        <Section title="Teacher notes">
          <TextArea path="teacherNotes" label="Notes, for you only" value={draft.teacherNotes} onChange={set('teacherNotes')} />
        </Section>

        <div className="lab-save-bar">
          <ErrorText text={error} />
          <ErrorText text={keeping.failing ? NOT_KEPT : null} />
          {blocker.state === 'blocked' && (
            <Question
              text="You have changes that are not saved."
              yes="Leave without saving"
              no="Keep editing"
              onYes={leave}
              onNo={stay}
            />
          )}
          <div className="actions">
            {/* Always there, because only a change inside it is read out. */}
            <p className="help" role="status" id={startsOverId}>
              {startsOver && 'Saving this starts the safety check over.'}
            </p>
            <button type="button" onClick={cancel}>
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              aria-describedby={startsOver ? startsOverId : undefined}
              onClick={() => void save()}
            >
              Save
            </button>
          </div>
        </div>
      </main>
    </ProblemContext>
  );
}

function Section({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {help && <p className="help">{help}</p>}
      {children}
    </section>
  );
}

interface RowFieldsProps<T> {
  change(next: T): void;
  path: string;
  item: T;
}

function MaterialFields({ item, change, path }: RowFieldsProps<Item<'materials'>>) {
  return (
    <>
      <TextField path={`${path}.name`} label="Name" value={item.name} onChange={(name) => change({ ...item, name })} />
      <div className="lab-line">
        <TextField
          number
          path={`${path}.amount`}
          label="Amount"
          value={item.amount}
          onChange={(amount) => change({ ...item, amount })}
        />
        <SelectField
          label="Measured in"
          value={item.unit}
          options={UNIT_OPTIONS}
          onChange={(unit) => change({ ...item, unit })}
        />
        <SelectField label="For" value={item.per} options={PER_OPTIONS} onChange={(per) => change({ ...item, per })} />
      </div>
      <label className="check">
        <input type="checkbox" checked={item.sds} onChange={(event) => change({ ...item, sds: event.target.checked })} />
        Its Safety Data Sheet must be read
      </label>
      <TextArea path={`${path}.note`} label="Note" value={item.note} onChange={(note) => change({ ...item, note })} />
    </>
  );
}

interface ProcedureFieldsProps {
  level: keyof LabDraft['procedures'];
  legend: string;
  draft: LabDraft;
  onChange(procedures: LabDraft['procedures']): void;
}

function ProcedureFields({ level, legend, draft: { procedures }, onChange }: ProcedureFieldsProps) {
  const procedure = procedures[level];
  const change = (patch: Partial<typeof procedure>) => onChange({ ...procedures, [level]: { ...procedure, ...patch } });
  return (
    <fieldset className="lab-procedure">
      <legend>{legend}</legend>
      <TextArea
        path={`procedures.${level}.intro`}
        label="What students read first"
        value={procedure.intro}
        onChange={(intro) => change({ intro })}
      />
      {level !== 'full' && <p className="help">Leave the steps out if students write their own.</p>}
      <Rows
        plain
        {...listOf(procedure.steps, (steps) => change({ steps }), '')}
        name="Step"
        path={`procedures.${level}.steps`}
        max={40}
      >
        {(step, { change: changeStep, path, label }) => (
          <TextArea path={path} label={label} value={step} onChange={changeStep} />
        )}
      </Rows>
    </fieldset>
  );
}

function TableFields({ table, change, path }: Omit<RowFieldsProps<Item<'dataTables'>>, 'item'> & { table: Item<'dataTables'> }) {
  const { columns, rows } = table;
  // Every row has one cell for each column.
  const addColumn = (index: number) => {
    const withBlank = (cells: string[]) => [...cells.slice(0, index), '', ...cells.slice(index)];
    change({ ...table, columns: withBlank(columns), rows: rows.map(withBlank) });
  };
  const removeColumn = (index: number) => {
    const without = (cells: string[]) => cells.filter((_, i) => i !== index);
    change({ ...table, columns: without(columns), rows: columns.length > 1 ? rows.map(without) : [] });
  };
  return (
    <>
      <TextField path={`${path}.title`} label="Name of the table" value={table.title} onChange={(title) => change({ ...table, title })} />
      <Rows
        plain
        {...listOf(columns, (next) => change({ ...table, columns: next }), '')}
        onAdd={addColumn}
        onRemove={removeColumn}
        name="Column"
        path={`${path}.columns`}
        max={10}
      >
        {(column, { change: changeColumn, path: columnPath, label }) => (
          <TextField path={columnPath} label={label} value={column} onChange={changeColumn} />
        )}
      </Rows>
      {columns.length > 0 && (
        <div className="lab-table-rows">
          <p className="help">A cell you leave empty is one that students fill in.</p>
          <Rows
            {...listOf(rows, (next) => change({ ...table, rows: next }), columns.map(() => ''))}
            name="Row"
            path={`${path}.rows`}
            max={40}
          >
            {(cells, { change: changeCells, path: rowPath }) => (
              <div className="lab-line">
                {cells.map((cell, index) => (
                  <TextField
                    key={index}
                    path={`${rowPath}.${index}`}
                    label={columns[index]?.trim() || `Column ${index + 1}`}
                    value={cell}
                    onChange={(next) => changeCells(cells.map((old, i) => (i === index ? next : old)))}
                  />
                ))}
              </div>
            )}
          </Rows>
        </div>
      )}
    </>
  );
}
