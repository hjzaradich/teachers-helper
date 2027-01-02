import { useEffect, useRef, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router';
import type { ClassInfo } from '../../../../shared/contract/people';
import { distinctLabels } from '../../../../shared/distinct-labels';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { PracticeNote } from '../../components/PracticeNote';
import { useAction } from '../../hooks/useAction';
import './style.css';

/** Under the sidebar. Straight in where it is clear which class is meant, and otherwise it asks. */
export function ClassViewButton() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { error, run } = useAction();
  const [choices, setChoices] = useState<ClassInfo[] | null>(null);
  const go = (path: string) => void navigate(path);

  const open = () =>
    void run(async () => {
      const classes = await invoke('classes:list', undefined);
      const onPage = matchPath('/classes/:id/*', pathname)?.params.id;
      const meant = classes.length === 1 ? classes[0] : classes.find(({ id }) => id === onPage);
      if (meant) go(`/class-view/${meant.id}`);
      else setChoices(classes);
    });

  return (
    <>
      <button type="button" className="class-view-button" onClick={open}>
        Class view
      </button>
      <ErrorText text={error} />
      {choices && <ChooseClass classes={choices} onGo={go} onClose={() => setChoices(null)} />}
    </>
  );
}

interface ChooseClassProps {
  classes: ClassInfo[];
  onGo(path: string): void;
  onClose(): void;
}

/** It is open for as long as it is on the page. Closing it gives the focus back to the button, as every dialog does. */
function ChooseClass({ classes, onGo, onClose }: ChooseClassProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const close = () => dialog.current?.close();
  const go = (path: string) => {
    close(); // first, so that a question about leaving the screen is not behind it
    onGo(path);
  };
  const labels = distinctLabels(classes.map(({ name }) => name));
  const listed = (practice: boolean) =>
    classes.map((each, i) => ({ ...each, label: labels[i] })).filter((each) => each.practice === practice);
  const list = (practice: boolean) => (
    <ul>
      {listed(practice).map(({ id, label }) => (
        <li key={id}>
          <button type="button" onClick={() => go(`/class-view/${id}`)}>
            {label}
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <dialog className="class-view-choice" aria-label="Class view" ref={dialog} onClose={onClose}>
      {classes.length === 0 ? (
        <>
          <p>Class view needs a class. Make one in Classes first, or load the practice class there.</p>
          <div className="actions">
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button type="button" className="primary" onClick={() => go('/classes')}>
              Go to Classes
            </button>
          </div>
        </>
      ) : (
        <>
          <p>Which class?</p>
          {listed(false).length > 0 && list(false)}
          {listed(true).length > 0 && (
            <>
              <PracticeNote />
              {list(true)}
            </>
          )}
          <div className="actions">
            <button type="button" onClick={close}>
              Cancel
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
