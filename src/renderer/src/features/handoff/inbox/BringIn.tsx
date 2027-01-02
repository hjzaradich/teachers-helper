import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { DraftInfo, ImportAnswer } from '../../../../../shared/contract/handoff';
import { invoke } from '../../../api';
import { ErrorText } from '../../../components/ErrorText';
import { useAction } from '../../../hooks/useAction';
import { onEscape } from '../../../on-escape';
import { useFileDrop } from '../../library/useFileDrop';
import { textOfAnswer } from './answer-file';

/** What came in with an answer. */
interface Arrived {
  text: string;
  drafts: DraftInfo[];
}

/** Takes an answer from Claude as a file, a dropped file or text, for when it does not come through the folder. */
export function BringIn() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [arrived, setArrived] = useState<Arrived | null>(null);
  const { error, run } = useAction();
  const openButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const firstDraft = useRef<HTMLAnchorElement>(null);
  const panelId = useId();
  const textId = useId();
  useEffect(() => firstDraft.current?.focus(), [arrived]);

  const bringIn = (take: () => Promise<ImportAnswer>) =>
    run(async () => {
      setArrived(null);
      const before = await invoke('drafts:list', undefined);
      const { added, message } = await take();
      if (added === 0) return setArrived(message === null ? null : { text: message, drafts: [] });
      setText('');
      setOpen(false);
      const isNew = ({ id }: DraftInfo) => !before.some((draft) => draft.id === id);
      const drafts = (await invoke('drafts:list', undefined)).filter(isNew).slice(0, added);
      const came = added === 1 ? '1 draft came in.' : `${added} drafts came in.`;
      setArrived({ text: [came, message].filter(Boolean).join(' '), drafts });
    });

  const isOver = useFileDrop((files) => {
    const [file, ...more] = files;
    if (!file) return;
    void bringIn(async () => {
      if (more.length > 0) throw new Error('Bring in one file at a time.');
      const dropped = await textOfAnswer(file).catch(() => {
        // Such as a folder.
        throw new Error('That file could not be read. Try it with “Choose a file…”.');
      });
      return invoke('handoff:importText', { text: dropped });
    });
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() === '') return field.current?.focus();
    void bringIn(() => invoke('handoff:importText', { text }));
  };
  const close = () => {
    setOpen(false);
    openButton.current?.focus();
  };

  return (
    <>
      <p className="handoff-bring">
        <button
          type="button"
          ref={openButton}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => setOpen(!open)}
        >
          Bring in an answer
        </button>
      </p>
      {open && (
        <form id={panelId} className="handoff-panel" aria-label="Bring in an answer" onSubmit={submit} onKeyDown={onEscape(close)}>
          <p>
            Only needed if Claude answered in a normal chat. Choose the file it gave you, drop that file anywhere on this
            page, or paste the whole answer.
          </p>
          <button type="button" autoFocus onClick={() => void bringIn(() => invoke('handoff:importFile', undefined))}>
            Choose a file…
          </button>
          <div className="field">
            <label htmlFor={textId}>Claude's answer as text</label>
            <textarea
              id={textId}
              ref={field}
              rows={4}
              spellCheck={false}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <div className="actions">
            <button type="button" onClick={close}>
              Close
            </button>
            <button type="submit" className="primary">
              Bring in this text
            </button>
          </div>
        </form>
      )}
      <div className="handoff-arrived">
        <p role="status">{arrived?.text}</p>
        {arrived && arrived.drafts.length > 0 && (
          <ul>
            {arrived.drafts.map(({ id, title }, i) => (
              <li key={id}>
                <Link to={`/claude-drafts/${id}`} ref={i === 0 ? firstDraft : undefined}>
                  Read “{title}”
                </Link>
              </li>
            ))}
          </ul>
        )}
        <ErrorText text={error} />
      </div>
      {isOver && (
        <div className="handoff-drop">
          <p>Drop to bring in Claude's answer</p>
        </div>
      )}
    </>
  );
}
