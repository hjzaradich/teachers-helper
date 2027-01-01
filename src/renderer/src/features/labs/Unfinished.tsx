import { useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { localDate } from '../../../../shared/dates';
import { longDate } from '../../../../shared/labs/words';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useQuery } from '../../hooks/useQuery';

/** "Friday, January 8 at 3:00 PM" */
function momentText(iso: string): string {
  const moment = new Date(iso);
  const time = moment.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${longDate(localDate(moment), localDate(new Date()))} at ${time}`;
}

/** Says on a lab's page, or in the list for a new lab, that there is an edit she has not saved. */
export function UnfinishedEdit({ id }: { id: string | null }) {
  const edit = useQuery('labs:getEdit', { id }, ['draft']);
  const navigate = useNavigate();
  return (
    <>
      <ErrorText text={edit.error} />
      {edit.data && (
        <div className="lab-notice lab-unfinished">
          <p>
            {id === null
              ? `You have a new lab that is not saved yet, from ${momentText(edit.data.keptAt)}.`
              : `You have changes to this lab that are not saved yet, from ${momentText(edit.data.keptAt)}. ` +
                'They are not on this page or in what you print.'}
          </p>
          <button
            type="button"
            onClick={() => void navigate(id === null ? '/teaching/labs/new' : `/teaching/labs/${id}/edit`)}
          >
            {id === null ? 'Go on with it' : 'Go on with your changes'}
          </button>
        </div>
      )}
    </>
  );
}

interface BroughtBackProps {
  /** For what describes the screen with this. */
  textId: string;
  keptAt: string;
  isNew: boolean;
  /** True if the lab is no longer as it was when she began. */
  labChanged: boolean;
  onDiscard(): void;
}

/** At the top of the editor, over an edit that was kept. */
export function BroughtBack({ textId, keptAt, isNew, labChanged, onDiscard }: BroughtBackProps) {
  const [asking, setAsking] = useState(false);
  const discardButton = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const keepThem = () => {
    setAsking(false);
    discardButton.current?.focus();
  };
  return (
    <section aria-labelledby={headingId}>
      <div className="lab-notice lab-unfinished">
        <div id={textId}>
          <h2 id={headingId}>Not saved yet</h2>
          <p>Here is what you typed, as it was on {momentText(keptAt)}.</p>
          {labChanged && (
            <p>The lab itself was changed after you began. Saving replaces the lab with what is on this screen.</p>
          )}
        </div>
        <button type="button" ref={discardButton} onClick={() => setAsking(true)}>
          Discard these changes
        </button>
      </div>
      {asking && (
        <Question
          text={
            isNew
              ? 'Discard this new lab? You start with an empty one, and cannot get this one back.'
              : 'Discard your changes? You see the lab as it is saved, and cannot get them back.'
          }
          yes="Discard changes"
          no="Keep them"
          onYes={onDiscard}
          onNo={keepThem}
        />
      )}
    </section>
  );
}
