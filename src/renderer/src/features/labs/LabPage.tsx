import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { LabContent } from '../../../../shared/content-formats';
import type { InquiryLevel, Lab } from '../../../../shared/contract/labs';
import {
  amountText,
  costText,
  daysBeforeText,
  DRAFT_NOTE,
  PER_TEXT,
  periodsText,
  SAFETY_STEPS,
} from '../../../../shared/labs/words';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { Question } from './Question';
import { useUnits } from './useUnits';

/** What the editor hands over when it has saved. */
export interface JustSaved {
  safetyStartsOver: boolean;
}

const LEVELS: { level: InquiryLevel; label: string }[] = [
  { level: 'full', label: 'Full procedure' },
  { level: 'questionOnly', label: 'Question only' },
  { level: 'studentDesigned', label: 'Student-designed' },
];

export function LabPage() {
  const { id = '' } = useParams();
  const lab = useQuery('labs:get', { id }, ['lab', 'lab_safety', 'lab_run', 'unit']);
  return (
    <main className="screen lab">
      {lab.data && <LabView key={id} lab={lab.data} />}
      <ErrorText text={lab.error} />
    </main>
  );
}

function LabView({ lab }: { lab: Lab }) {
  const { id, content } = lab;
  const unit = useUnits().find((each) => each.id === lab.unitId);
  const heading = useRef<HTMLHeadingElement>(null);
  const savedId = useId();
  const justSaved = useJustSaved();
  const safetyDone = Object.values(lab.safety).filter(Boolean).length;
  useEffect(() => {
    if (justSaved) heading.current?.focus();
  }, [justSaved]);

  return (
    <>
      <h1 ref={heading} tabIndex={-1} aria-describedby={justSaved ? savedId : undefined}>
        {content.title}
      </h1>
      {justSaved && (
        <p className="lab-notice" id={savedId}>
          Saved.{justSaved.safetyStartsOver && ' The safety check starts over, because the lab changed.'}
        </p>
      )}
      {!lab.verified && <p className="lab-draft">{DRAFT_NOTE}</p>}
      {safetyDone < SAFETY_STEPS.length && (
        <p className="help">
          Safety check {safetyDone} of {SAFETY_STEPS.length}
        </p>
      )}
      {lab.source !== 'own' && <ReadIt lab={lab} />}
      <EditOrDelete id={id} title={content.title} />

      {content.drivingQuestion && <p className="lab-driving-question">{content.drivingQuestion}</p>}
      {content.summary && <p className="lab-written">{content.summary}</p>}
      <dl className="lab-facts">
        {content.topic && <Fact name="Topic">{content.topic}</Fact>}
        {unit && <Fact name="Unit">{unit.label}</Fact>}
        <Fact name="Time">{periodsText(content.periods)}</Fact>
        <Fact name="Students per group">{content.studentsPerGroup}</Fact>
        <Fact name="Cost per group">{costText(content.costPerGroup)}</Fact>
      </dl>
      <Content content={content} />
    </>
  );
}

/** Read once, so that coming back to the page later does not say again that the lab was saved. */
function useJustSaved(): JustSaved | null {
  const { state, pathname } = useLocation();
  const navigate = useNavigate();
  const [justSaved] = useState(state as JustSaved | null);
  useEffect(() => {
    if (justSaved) void navigate(pathname, { replace: true, state: null });
  }, [justSaved, pathname, navigate]);
  return justSaved;
}

function ReadIt({ lab }: { lab: Lab }) {
  // What she just chose, shown until the lab says the same.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const { error, run } = useAction();
  useEffect(() => setChosen((current) => (current === lab.verified ? null : current)), [lab]);

  const setVerified = (verified: boolean) =>
    run(async () => {
      setChosen(verified);
      try {
        await invoke('labs:setVerified', { id: lab.id, verified });
      } catch (thrown) {
        setChosen(null);
        throw thrown;
      }
    });

  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={chosen ?? lab.verified}
          onChange={(event) => void setVerified(event.target.checked)}
        />
        I have read this lab and it suits my class
      </label>
      <ErrorText text={error} />
    </>
  );
}

function EditOrDelete({ id, title }: { id: string; title: string }) {
  const [asking, setAsking] = useState(false);
  const { error, run } = useAction();
  const navigate = useNavigate();
  const deleteButton = useRef<HTMLButtonElement>(null);

  const remove = () =>
    run(async () => {
      await invoke('labs:delete', { id });
      void navigate('/teaching/labs', { replace: true });
    });
  const keep = () => {
    setAsking(false);
    deleteButton.current?.focus();
  };

  return (
    <>
      <div className="lab-actions">
        <button type="button" onClick={() => void navigate(`/teaching/labs/${id}/edit`)}>
          Edit
        </button>
        <button type="button" ref={deleteButton} onClick={() => setAsking(true)}>
          Delete
        </button>
      </div>
      {asking && (
        <Question
          text={`Delete “${title}”? Its planned dates and their prep tasks go too. You cannot get them back.`}
          yes="Delete lab"
          no="Keep it"
          onYes={() => void remove()}
          onNo={keep}
        />
      )}
      <ErrorText text={error} />
    </>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Content({ content }: { content: LabContent }) {
  const [level, setLevel] = useState<InquiryLevel>('full');
  const procedure = content.procedures[level];
  const levelName = useId();
  return (
    <>
      <Part title="Equipment" empty={content.equipment.length === 0}>
        <Table columns={['Name', 'Per group', 'Note']}>
          {content.equipment.map((item, i) => (
            <tr key={i}>
              <th scope="row">{item.name}</th>
              <td>{item.perGroup}</td>
              <td>{item.note}</td>
            </tr>
          ))}
        </Table>
      </Part>

      <Part title="Materials" empty={content.materials.length === 0}>
        <Table columns={['Name', 'Amount', 'Note']}>
          {content.materials.map((item, i) => (
            <tr key={i}>
              <th scope="row">{item.name}</th>
              <td>
                {amountText(item)} {PER_TEXT[item.per]}
              </td>
              <td>
                {item.sds && <strong>Read its Safety Data Sheet. </strong>}
                {item.note}
              </td>
            </tr>
          ))}
        </Table>
      </Part>

      <Part title="Procedure">
        <fieldset className="lab-levels">
          <legend>Which version</legend>
          {LEVELS.map((each) => (
            <label key={each.level}>
              <input
                type="radio"
                name={levelName}
                checked={level === each.level}
                onChange={() => setLevel(each.level)}
              />
              {each.label}
            </label>
          ))}
        </fieldset>
        {procedure.intro && <p className="lab-written">{procedure.intro}</p>}
        {procedure.steps.length > 0 ? (
          <ol>
            {procedure.steps.map((step, i) => (
              <li key={i} className="lab-written">
                {step}
              </li>
            ))}
          </ol>
        ) : (
          <p className="help">{level === 'full' ? 'No steps yet.' : 'Students write their own steps.'}</p>
        )}
      </Part>

      <Part title="Data tables" empty={content.dataTables.length === 0}>
        {content.dataTables.map((table, i) => (
          <Table key={i} caption={table.title} columns={table.columns}>
            {table.rows.map((cells, r) => (
              <tr key={r}>
                {cells.map((cell, c) => (
                  <td key={c}>{cell}</td>
                ))}
              </tr>
            ))}
          </Table>
        ))}
      </Part>

      <Part title="Analysis questions" empty={content.analysisQuestions.length === 0}>
        <ol>
          {content.analysisQuestions.map(({ question, answer }, i) => (
            <li key={i}>
              <p className="lab-written">{question}</p>
              {answer && <p className="lab-written lab-quiet">Answer: {answer}</p>}
            </li>
          ))}
        </ol>
      </Part>

      <Part title="Hazards" empty={content.hazards.length === 0}>
        <ul>
          {content.hazards.map(({ hazard, precaution }, i) => (
            <li key={i}>
              <p className="lab-written">{hazard}</p>
              {precaution && <p className="lab-written lab-quiet">What students do: {precaution}</p>}
            </li>
          ))}
        </ul>
      </Part>

      <Part title="Prep steps" empty={content.prepSteps.length === 0}>
        <ul>
          {content.prepSteps.map(({ text, daysBefore }, i) => (
            <li key={i} className="lab-written">
              <strong>{daysBeforeText(daysBefore)}:</strong> {text}
            </li>
          ))}
        </ul>
      </Part>

      <Part title="Teacher notes" empty={content.teacherNotes === ''}>
        <p className="lab-written">{content.teacherNotes}</p>
      </Part>
    </>
  );
}

function Part({ title, empty, children }: { title: string; empty?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {empty ? <p className="help">Nothing here yet.</p> : children}
    </section>
  );
}

function Table({ caption, columns, children }: { caption?: string; columns: string[]; children: ReactNode }) {
  return (
    <table className="lab-table">
      {caption && <caption>{caption}</caption>}
      <thead>
        <tr>
          {columns.map((column, i) => (
            <th key={i} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}
