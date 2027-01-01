import { useId } from 'react';
import type { InquiryLevel, Lab } from '../../../../shared/contract/labs';
import { handoutGaps, LEVELS, named } from '../../../../shared/labs/words';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useQuery } from '../../hooks/useQuery';
import { isPrintable, PrintButtons } from './print';
import { SavedCheck } from './SavedCheck';

interface BeforeYouPrintProps {
  lab: Lab;
  /** The version of the handout. */
  level: InquiryLevel;
  onLevel(level: InquiryLevel): void;
}

/** The reading step and the safety check, with what they hold back. */
export function BeforeYouPrint({ lab, level, onLevel }: BeforeYouPrintProps) {
  const { data: steps = [], error } = useQuery('labs:safetySteps', undefined, []);
  const headingId = useId();
  const leftId = useId();
  const levelId = useId();
  const left = [...(lab.verified ? [] : ['Read this lab']), ...steps.filter(({ key }) => !lab.safety[key]).map(({ title }) => title)];
  const printable = isPrintable(lab);

  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Before you print</h2>
      <ErrorText text={error} />
      <ol className="lab-steps">
        <li>
          <SavedCheck
            label="I have read this lab and it suits my class"
            checked={lab.verified}
            answer={lab}
            save={(verified) => invoke('labs:setVerified', { id: lab.id, verified })}
          />
        </li>
        {steps.map(({ key, title, detail }) => (
          <li key={key}>
            <SavedCheck
              label={title}
              describedBy={`${headingId}-${key}`}
              checked={lab.safety[key] !== null}
              answer={lab}
              save={(confirmed) => invoke('labs:confirmSafety', { id: lab.id, step: key, confirmed })}
            />
            <div className="lab-step-text">
              <p className="lab-quiet" id={`${headingId}-${key}`}>
                {detail}
              </p>
              {key === 'sds' && <ToLookUp lab={lab} />}
            </div>
          </li>
        ))}
      </ol>
      {/* Always there, because only a change inside it is read out. */}
      <p role="status" id={leftId}>
        {printable && 'All steps are done. You can print the handout and the prep sheet.'}
        {!printable && left.length > 0 && `Still to do before you can print the handout and the prep sheet: ${left.join(' · ')}`}
      </p>
      <div className="lab-print">
        <div className="field">
          <label htmlFor={levelId}>Version of the handout</label>
          <select id={levelId} value={level} onChange={(event) => onLevel(event.target.value as InquiryLevel)}>
            {LEVELS.map((each) => (
              <option key={each.level} value={each.level}>
                {each.label}
              </option>
            ))}
          </select>
        </div>
        <PrintButtons
          what="handout"
          ask={(to) => ({ labId: lab.id, what: 'handout', level, to })}
          notYet={printable ? undefined : leftId}
        />
      </div>
      <div role="status">
        {handoutGaps(lab.content, level).map((gap) => (
          <p key={gap} className="help">
            {gap}
          </p>
        ))}
      </div>
      <div className="lab-print">
        <PrintButtons what="teacher notes" ask={(to) => ({ labId: lab.id, what: 'notes', to })} />
      </div>
      <p className="help">You can print the teacher notes at any time. You need them for the trial run.</p>
    </section>
  );
}

function ToLookUp({ lab }: { lab: Lab }) {
  const names = lab.content.materials.filter(({ sds }) => sds).map(({ name }) => named(name));
  if (names.length === 0) return <p>No material in this lab is marked as having a Safety Data Sheet to read.</p>;
  return (
    <>
      <p>Marked in this lab:</p>
      <ul>
        {names.map((name, i) => (
          <li key={i}>{name}</li>
        ))}
      </ul>
    </>
  );
}
