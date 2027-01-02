import { useId, useState } from 'react';
import type { BatchInfo } from '../../../../../shared/contract/handoff';
import { invoke } from '../../../api';
import { ErrorText } from '../../../components/ErrorText';
import { useAction } from '../../../hooks/useAction';
import { KIND_MINUTES } from '../words';
import { copyText } from './copy-text';

const SENTENCE = "Do my Teacher's Helper requests.";
const NOT_COPIED = 'That could not be copied. Type it, or select it and copy it yourself.';

/** What she does in Claude once her requests are in the hand-off folder. There for as long as one waits for its answer. */
export function Steps({ sent }: { sent: BatchInfo[] }) {
  const id = useId();
  const { error, run } = useAction();
  const [copied, setCopied] = useState(false);
  const jobs = sent.flatMap((batch) => batch.jobs);
  const minutes = jobs.reduce((sum, { type }) => sum + KIND_MINUTES[type], 0);

  const copy = () =>
    run(async () => {
      const worked = copyText(SENTENCE);
      setCopied(worked);
      if (!worked) return NOT_COPIED;
    });

  return (
    <section className="panel ask-steps" aria-labelledby={id}>
      <h2 id={id}>Now ask Claude to do it</h2>
      <ol>
        <li>
          <p>Open the Claude app and start a Cowork task with your hand-off folder.</p>
          <button type="button" onClick={() => void run(() => invoke('handoff:showFolder', undefined))}>
            Show the folder
          </button>
        </li>
        <li>
          <p>
            Type: <strong>{SENTENCE}</strong>
          </p>
          <button type="button" onClick={() => void copy()}>
            Copy
          </button>{' '}
          {/* Always there, because only a change inside it is read out. */}
          <span role="status">{copied && 'Copied.'}</span>
        </li>
        <li>
          <p>
            Leave the Claude app open and your Mac awake. A lab takes about {KIND_MINUTES['lab-draft']} minutes, and other
            drafts take less. You can do something else: the draft shows up here by itself.
          </p>
          {jobs.length > 1 && (
            <p>
              These {jobs.length} will take about {minutes} minutes.
            </p>
          )}
        </li>
      </ol>
      <ErrorText text={error} />
      <details>
        <summary>Without the shared folder</summary>
        <ol>
          <li>
            <p>
              Attach request.json to a normal chat with Claude. If there is a folder named files beside it, attach what is in
              that too.
              {sent.length > 1 && ' You have sent requests more than once, so use a chat of its own for each of these files.'}
            </p>
            {sent.map((batch) => (
              <p key={batch.id} className="ask-file">
                {sent.length > 1 && <span id={`${id}-${batch.id}`}>{batch.jobs.map(({ title }) => title).join(', ')}</span>}
                <button
                  type="button"
                  aria-describedby={sent.length > 1 ? `${id}-${batch.id}` : undefined}
                  onClick={() => void run(() => invoke('handoff:showRequest', { batchId: batch.id }))}
                >
                  Show the file
                </button>
              </p>
            ))}
          </li>
          <li>
            <p>Type the same sentence.</p>
          </li>
          <li>
            <p>When Claude is done, bring the answer back with Bring in an answer on this page.</p>
          </li>
        </ol>
      </details>
    </section>
  );
}
