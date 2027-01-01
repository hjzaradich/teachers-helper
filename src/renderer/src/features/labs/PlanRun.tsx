import './no-eval';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { LabContent } from '../../../../shared/content-formats';
import type { Lab, LabRun } from '../../../../shared/contract/labs';
import { localDate } from '../../../../shared/dates';
import { firstProblem, toNumber, type Problem } from '../../../../shared/labs/draft';
import { prepDay } from '../../../../shared/labs/prep';
import { equipmentFor, runSizeSchema, scaleMaterials, type RunSize } from '../../../../shared/labs/scale';
import {
  groupsText,
  longDate,
  named,
  ROUNDED_NOTE,
  runLabels,
  sectionsText,
  spareText,
  writtenPrepSteps,
} from '../../../../shared/labs/words';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { onEscape } from '../../on-escape';
import { DateField, ProblemContext, TextField } from './fields';
import { MaterialNote, Table } from './parts';
import { isPrintable, PrintButtons } from './print';

const LABELS: Record<keyof RunSize, string> = {
  sections: 'Class sections',
  groupsPerSection: 'Groups in each section',
  sparePercent: 'Spare, in percent',
};
const FIRST_SIZE: Record<keyof RunSize, string> = { sections: '1', groupsPerSection: '8', sparePercent: '10' };
const NO_DATE: Problem = { path: 'date', text: 'needs to be a full date' };

const today = () => localDate(new Date());
const written = (date: string) => longDate(date, today());

/** The days this lab is planned for, and the form that plans another. */
export function PlannedRuns({ lab }: { lab: Lab }) {
  const [planning, setPlanning] = useState(false);
  const [notice, setNotice] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const planButton = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);
  const headingId = useId();
  const labels = runLabels(lab.runs, today());

  // The button is back only once the form is gone.
  useEffect(() => {
    if (!planning && cancelled.current) planButton.current?.focus();
    cancelled.current = false;
  }, [planning]);

  const start = () => {
    setNotice('');
    setPlanning(true);
  };
  const finish = (text: string) => {
    setNotice(text);
    heading.current?.focus();
  };

  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId} ref={heading} tabIndex={-1}>
        Planned runs
      </h2>
      {/* Always there, because only a change inside it is read out. */}
      <div role="status">{notice && <p className="lab-notice">{notice}</p>}</div>
      {lab.runs.length === 0 && !planning && <p className="help">Nothing planned yet.</p>}
      {lab.runs.length > 0 && (
        <ul className="lab-runs" aria-labelledby={headingId}>
          {lab.runs.map((run) => (
            <PlannedRun
              key={run.id}
              run={run}
              label={labels.get(run.id) ?? ''}
              content={lab.content}
              printable={isPrintable(lab)}
              onChanged={finish}
            />
          ))}
        </ul>
      )}
      {planning ? (
        <Planner
          lab={lab}
          onPlanned={(text) => {
            setPlanning(false);
            finish(text);
          }}
          onCancel={() => {
            cancelled.current = true;
            setPlanning(false);
          }}
        />
      ) : (
        <button type="button" className="lab-plan-button" ref={planButton} onClick={start}>
          Plan a run
        </button>
      )}
    </section>
  );
}

interface PlannerProps {
  lab: Lab;
  onPlanned(notice: string): void;
  onCancel(): void;
}

function Planner({ lab, onPlanned, onCancel }: PlannerProps) {
  const [date, setDate] = useState('');
  const [typed, setTyped] = useState(FIRST_SIZE);
  const { problem, setProblem, form } = useFormProblem();
  const { error, run } = useAction();

  const size: RunSize = {
    sections: toNumber(typed.sections),
    groupsPerSection: toNumber(typed.groupsPerSection),
    sparePercent: toNumber(typed.sparePercent),
  };
  const sizeProblem = firstProblem(runSizeSchema, size);

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const found = date ? sizeProblem : NO_DATE;
      setProblem(found);
      if (found) return;
      await invoke('labs:planRun', { labId: lab.id, date, ...size });
      onPlanned(`Planned for ${written(date)}. ${tasksText(lab.content, date)}`);
    });
  };

  const sizeField = (key: keyof RunSize) => (
    <TextField
      number
      path={key}
      label={LABELS[key]}
      value={typed[key]}
      onChange={(text) => {
        setProblem(null);
        setTyped({ ...typed, [key]: text });
      }}
    />
  );

  return (
    <ProblemContext value={problem}>
      <form className="lab-planner" aria-label="Plan a run" noValidate ref={form} onSubmit={save} onKeyDown={onEscape(onCancel)}>
        <div className="lab-line">
          <DateField
            path="date"
            label="Date"
            min={today()}
            value={date}
            onChange={(next) => {
              setProblem(null);
              setDate(next);
            }}
          />
          {sizeField('sections')}
          {sizeField('groupsPerSection')}
          {sizeField('sparePercent')}
        </div>
        {sizeProblem ? (
          <p className="help">
            To see the amounts: “{LABELS[sizeProblem.path as keyof RunSize]}” {sizeProblem.text}.
          </p>
        ) : (
          <Amounts content={lab.content} size={size} />
        )}
        <p className="help">
          Each prep step becomes a task with a date. If you edit the lab later, the tasks stay as they are.
        </p>
        <ErrorText text={error} />
        <div className="actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Save this run
          </button>
        </div>
      </form>
    </ProblemContext>
  );
}

function tasksText(content: LabContent, date: string): string {
  const steps = writtenPrepSteps(content);
  if (steps.length === 0) return 'The lab has no prep steps, so there are no prep tasks.';
  const late = steps.filter(({ daysBefore }) => prepDay(date, daysBefore, today()).late).length;
  const all = steps.length === 1 ? 'Its 1 prep task is on Today.' : `Its ${steps.length} prep tasks are on Today.`;
  if (late === 0) return all;
  if (late > 1) return `${all} ${late} of them are due today, because their day has passed.`;
  return `${all} ${steps.length === 1 ? 'It' : '1 of them'} is due today, because its day has passed.`;
}

/** What keeps a form from being saved. The field it is about gets the focus. */
function useFormProblem() {
  const [problem, setProblem] = useState<Problem | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (problem) form.current?.querySelector<HTMLElement>(`[data-path="${problem.path}"]`)?.focus();
  }, [problem]);
  return { problem, setProblem, form };
}

interface PlannedRunProps {
  run: LabRun;
  /** Its day, and more if there is another run on that day. */
  label: string;
  content: LabContent;
  printable: boolean;
  onChanged(notice: string): void;
}

function PlannedRun({ run: planned, label, content, printable, onChanged }: PlannedRunProps) {
  const [showing, setShowing] = useState(false);
  const [doing, setDoing] = useState<'move' | 'delete' | null>(null);
  const { error, run } = useAction();
  const moveButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const amountsId = useId();
  const notYetId = useId();
  const { sections, groupsPerSection, sparePercent } = planned;

  const stop = () => {
    setDoing(null);
    (doing === 'move' ? moveButton : deleteButton).current?.focus();
  };
  const remove = () =>
    run(async () => {
      await invoke('labs:deleteRun', { runId: planned.id });
      onChanged(`The run on ${label} and its prep tasks are deleted.`);
    });

  return (
    <li>
      <div className="lab-run">
        <div>
          <strong>{written(planned.date)}</strong>
          <p className="lab-quiet">
            {sectionsText(sections)} · {groupsText(groupsPerSection)} · {spareText(sparePercent)}
          </p>
        </div>
        <div className="lab-buttons">
          <button
            type="button"
            aria-label={`Amounts for ${label}`}
            aria-expanded={showing}
            aria-controls={showing ? amountsId : undefined}
            onClick={() => setShowing(!showing)}
          >
            Amounts
          </button>
          <button type="button" aria-label={`Move the run on ${label}`} ref={moveButton} onClick={() => setDoing('move')}>
            Move
          </button>
          <button
            type="button"
            aria-label={`Delete the run on ${label}`}
            ref={deleteButton}
            onClick={() => setDoing('delete')}
          >
            Delete
          </button>
        </div>
      </div>
      <PrintButtons
        what="prep sheet"
        about={` for ${label}`}
        ask={(to) => ({ runId: planned.id, what: 'prep-sheet', to })}
        notYet={printable ? undefined : notYetId}
      />
      {!printable && (
        <p className="help" id={notYetId}>
          To print it, first finish the steps under “Before you print”.
        </p>
      )}
      {doing === 'move' && (
        <MoveRun
          run={planned}
          onMoved={(notice) => {
            setDoing(null);
            onChanged(notice);
          }}
          onCancel={stop}
        />
      )}
      {doing === 'delete' && (
        <Question
          text={`Delete the run on ${label}? Its prep tasks go too, also those that are done. You cannot get them back.`}
          yes="Delete run"
          no="Keep it"
          onYes={() => void remove()}
          onNo={stop}
        />
      )}
      <ErrorText text={error} />
      {showing && (
        <div id={amountsId}>
          <Amounts content={content} size={planned} />
        </div>
      )}
    </li>
  );
}

function MoveRun({ run: planned, onMoved, onCancel }: { run: LabRun; onMoved(notice: string): void; onCancel(): void }) {
  const [date, setDate] = useState(planned.date);
  const { problem, setProblem, form } = useFormProblem();
  const { error, run } = useAction();

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      setProblem(date ? null : NO_DATE);
      if (!date) return;
      await invoke('labs:moveRun', { runId: planned.id, date });
      onMoved(`Moved to ${written(date)}. Prep tasks that are not done moved with it.`);
    });
  };

  return (
    <ProblemContext value={problem}>
      <form
        className="lab-planner"
        aria-label="Move this run"
        noValidate
        ref={form}
        onSubmit={save}
        onKeyDown={onEscape(onCancel)}
      >
        <DateField
          path="date"
          label="New date"
          min={today()}
          value={date}
          onChange={(next) => {
            setProblem(null);
            setDate(next);
          }}
        />
        <p className="help">Prep tasks that are not done move with it.</p>
        <ErrorText text={error} />
        <div className="actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Save new date
          </button>
        </div>
      </form>
    </ProblemContext>
  );
}

function Amounts({ content, size }: { content: LabContent; size: RunSize }) {
  const materials = scaleMaterials(content, size);
  const equipment = equipmentFor(content, size.groupsPerSection);
  return (
    <div className="lab-amounts">
      {materials.length > 0 ? (
        <>
          <p className="help">{ROUNDED_NOTE}</p>
          <Table items caption="Materials for all sections, with the spare" columns={['Name', 'Amount', 'Note']}>
            {materials.map((item, i) => (
              <tr key={i}>
                <th scope="row">{named(item.name)}</th>
                <td>{item.text}</td>
                <td>
                  <MaterialNote {...item} />
                </td>
              </tr>
            ))}
          </Table>
        </>
      ) : (
        <p className="help">This lab has no materials yet.</p>
      )}
      {equipment.length > 0 && (
        <Table items caption="Equipment, used again by each section" columns={['Name', 'How many', 'Note']}>
          {equipment.map((item, i) => (
            <tr key={i}>
              <th scope="row">{named(item.name)}</th>
              <td>{item.count}</td>
              <td>{item.note}</td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
