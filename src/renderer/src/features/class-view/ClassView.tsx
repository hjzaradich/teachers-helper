import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { messageOf } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { PracticeNote } from '../../components/PracticeNote';
import { Question } from '../../components/Question';
import { focusHeading } from '../../focus-heading';
import { useAction } from '../../hooks/useAction';
import { Groups } from './Groups';
import { Picker } from './Picker';
import { Seats } from './Seats';
import { Timer } from './Timer';
import { clockText, useTimer } from './timer';
import { changeVisit, enterClassView, findPlace, leaveClassView, TOOLS, useVisit, type Shown } from './visit';
import './style.css';

/** The screen of the address that leads to class view. It draws nothing: App does, once class view is on. */
export function EnterClassView() {
  const { classId = '' } = useParams();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    enterClassView(classId).catch((thrown) => !gone && setError(messageOf(thrown)));
    return () => void (gone = true);
  }, [classId]);

  if (error === null) return null;
  return (
    <main className="screen">
      <h1>Class view</h1>
      <ErrorText text={error} />
      <p>
        <Link to="/today">Go to Today</Link>
      </p>
    </main>
  );
}

/** A link or file that is let go on the projector would open. */
function useRefuseDrops() {
  useEffect(() => {
    const refuse = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', refuse);
    window.addEventListener('drop', refuse);
    return () => {
      window.removeEventListener('dragover', refuse);
      window.removeEventListener('drop', refuse);
    };
  }, []);
}

const notLeft = (thrown: unknown) => new Error(`Class view could not be left. ${messageOf(thrown)}`, { cause: thrown });

/** In place of class view when that cannot be shown. It knows nothing of the students, and waits for her click. */
export function ClassViewTrouble({ text, goToday }: { text: string; goToday(): Promise<void> }) {
  useRefuseDrops();
  const { error, run } = useAction();
  const leave = () =>
    void run(() =>
      leaveClassView(goToday).catch((thrown) => {
        throw notLeft(thrown);
      }),
    );
  return (
    <main className="card">
      <h1 tabIndex={-1} ref={focusHeading}>
        Class view
      </h1>
      <ErrorText text={error ?? text} />
      <div className="actions">
        <button type="button" onClick={leave}>
          Leave class view
        </button>
        <button type="button" className="primary" onClick={() => void findPlace()}>
          Try again
        </button>
      </div>
    </main>
  );
}

/** For class view that fails while it is drawn. A lock, and Try again, take it away with what failed in it. */
export class ClassViewBoundary extends Component<{ goToday(): Promise<void>; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return <ClassViewTrouble text="Class view could not be shown." goToday={this.props.goToday} />;
  }
}

/**
 * The whole window, in place of every other screen and not one of them, so that no link, key or step back
 * in the history can bring one of those to the projector. Nothing about a student is here but the name.
 */
export function ClassView({ shown, goToday }: { shown: Shown; goToday(): Promise<void> }) {
  useRefuseDrops();
  const { data } = shown;
  const { tool } = useVisit();
  const timer = useTimer();
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [members, setMembers] = useState<typeof data.groups | null>(data.groups);
  const { error, run } = useAction();
  const before = useRef<HTMLElement | null>(null);

  const ask = () => {
    before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAsking(true);
  };
  const stay = () => {
    setAsking(false);
    before.current?.focus();
  };
  const leave = () => {
    setAsking(false);
    // The names go first, and class view after them. If it cannot be left they come back.
    setLeaving(true);
    void run(async () => {
      try {
        await leaveClassView(goToday);
      } catch (thrown) {
        setLeaving(false);
        throw notLeft(thrown);
      }
    });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Prevented by what was open and has closed with it.
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.repeat) return;
      event.preventDefault();
      if (asking) stay();
      else if (!leaving) ask();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (leaving) return <main className="class-view" />;
  const time = timer.at === 'up' ? 'Time is up' : timer.at === 'idle' ? null : clockText(timer.left);
  return (
    <main className="class-view">
      <header>
        <h1 tabIndex={-1} ref={focusHeading}>
          {data.className}
        </h1>
        <nav aria-label="Tools">
          {TOOLS.map((each) => (
            <button key={each} type="button" aria-current={each === tool || undefined} onClick={() => changeVisit({ tool: each })}>
              {each}
            </button>
          ))}
        </nav>
        {tool !== 'Timer' && time && (
          <p className="class-view-time" data-at={timer.at}>
            {time}
          </p>
        )}
        <button type="button" className="class-view-leave" onClick={leave}>
          Leave class view
        </button>
      </header>
      <p className="class-view-unseen" role="status" data-testid="time-said">
        {timer.at === 'up' && 'Time is up'}
      </p>
      <ErrorText text={error} />
      {asking && (
        <div className="class-view-asking">
          <Question
            text="Leave class view? The projector then shows your own screens again."
            yes="Leave"
            no="Stay"
            onYes={leave}
            onNo={stay}
          />
        </div>
      )}
      {tool === 'Timer' && <Timer />}
      {tool === 'Pick a name' && <Picker {...shown} />}
      {tool === 'Groups' && <Groups {...shown} members={members} onMade={setMembers} />}
      {tool === 'Seats' && <Seats data={data} />}
      {data.practice && <PracticeNote />}
    </main>
  );
}
