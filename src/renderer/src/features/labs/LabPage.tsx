import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { LabContent } from '../../../../shared/content-formats';
import type { InquiryLevel, Lab } from '../../../../shared/contract/labs';
import {
  amountText,
  askedQuestions,
  costText,
  daysBeforeText,
  DRAFT_NOTE,
  LEVELS,
  named,
  PER_TEXT,
  perGroupText,
  periodsText,
  UNASKED_LABEL,
  unaskedAnswers,
  writtenPrepSteps,
} from '../../../../shared/labs/words';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { useUnits } from '../../hooks/useUnits';
import { BeforeYouPrint } from './BeforeYouPrint';
import { MaterialNote, Part, Table } from './parts';
import { PlannedRuns } from './PlanRun';
import { UnfinishedEdit } from './Unfinished';

/** What the editor hands over when it has saved. */
export interface JustSaved {
  safetyStartsOver: boolean;
  runsKeepOldPrep: boolean;
  /** What became of what she typed while it was being saved. Null if that was nothing. */
  typedSince: 'kept' | 'lost' | null;
}

export function LabPage() {
  const { id = '' } = useParams();
  const lab = useQuery('labs:get', { id }, ['lab', 'lab_safety', 'lab_run', 'unit']);
  return (
    <main className="screen lab">
      {lab.data && <LabView key={id} lab={lab.data} />}
      {lab.error && !lab.data && <h1>Lab</h1>}
      <ErrorText text={lab.error} />
    </main>
  );
}

function LabView({ lab }: { lab: Lab }) {
  const { id, content } = lab;
  const unit = useUnits()?.find((each) => each.id === lab.unitId);
  const heading = useRef<HTMLHeadingElement>(null);
  const savedId = useId();
  // One choice for what the page shows and what the handout has.
  const [level, setLevel] = useState<InquiryLevel>('full');
  const justSaved = useJustSaved();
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
          Saved.
          {justSaved.typedSince === 'kept' && ' What you typed while it was being saved is not in it yet.'}
          {justSaved.typedSince === 'lost' && ' What you typed while it was being saved could not be kept.'}
          {justSaved.safetyStartsOver && ' The safety check starts over, because the lab changed.'}
          {justSaved.runsKeepOldPrep &&
            ' Planned runs keep the prep tasks they have. To get the new ones, delete the run and plan it again.'}
        </p>
      )}
      <UnfinishedEdit id={id} />
      {!lab.verified && <p className="draft">{DRAFT_NOTE}</p>}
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
      <BeforeYouPrint lab={lab} level={level} onLevel={setLevel} />
      <PlannedRuns lab={lab} />
      <LabContents content={content} level={level} onLevel={setLevel} />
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
          text={`Delete “${title}”? Its planned runs and their prep tasks go too. You cannot get them back.`}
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

interface ContentProps {
  content: LabContent;
  level: InquiryLevel;
  onLevel(level: InquiryLevel): void;
}

/** Everything a lab is made of, from its equipment to the notes, to be read. */
export function LabContents({ content, level, onLevel }: ContentProps) {
  const procedure = content.procedures[level];
  const questions = askedQuestions(content);
  const unasked = unaskedAnswers(content);
  const prepSteps = writtenPrepSteps(content);
  const levelName = useId();
  return (
    <>
      <Part title="Equipment" empty={content.equipment.length === 0}>
        <Table items columns={['Name', 'How many', 'Note']}>
          {content.equipment.map((item, i) => (
            <tr key={i}>
              <th scope="row">{named(item.name)}</th>
              <td>{perGroupText(item.perGroup)}</td>
              <td>{item.note}</td>
            </tr>
          ))}
        </Table>
      </Part>

      <Part title="Materials" empty={content.materials.length === 0}>
        <Table items columns={['Name', 'Amount', 'Note']}>
          {content.materials.map((item, i) => (
            <tr key={i}>
              <th scope="row">{named(item.name)}</th>
              <td>
                {amountText(item)} {PER_TEXT[item.per]}
              </td>
              <td>
                <MaterialNote {...item} />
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
                onChange={() => onLevel(each.level)}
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

      <Part title="Analysis questions" empty={questions.length + unasked.length === 0}>
        {questions.length > 0 && (
          <ol>
            {questions.map(({ question, answer }, i) => (
              <li key={i}>
                <p className="lab-written">{question}</p>
                {answer && <p className="lab-written lab-quiet">Answer: {answer}</p>}
              </li>
            ))}
          </ol>
        )}
        {unasked.map((answer, i) => (
          <p key={i} className="lab-written lab-quiet">
            {UNASKED_LABEL} {answer}
          </p>
        ))}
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

      <Part title="Prep steps" empty={prepSteps.length === 0}>
        <ul>
          {prepSteps.map(({ text, daysBefore }, i) => (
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
