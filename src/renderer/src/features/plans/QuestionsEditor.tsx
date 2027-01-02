import { useId, useState, type ReactNode } from 'react';
import type { DraftEdit, DraftViewProps } from '../handoff/DraftViews';
import { LongText, ShortText, Written } from './fields';
import { PlanRows } from './PlanRows';
import {
  asQuestions,
  BLANK_CHECK_IN,
  BLANK_HOOK,
  choicesOf,
  fromRows,
  isWritten,
  rightPlace,
  rowsOf,
  sameChoices,
  startOf,
  withChoices,
  type CheckInEdit,
  type Choice,
  type HookEdit,
  type QuestionRows,
  type Row,
} from './question-edit';
import './style.css';
import './questions.css';

// As many as the schema of a set allows.
const MAX = { hooks: 20, checkIns: 30, choices: 5 };

interface QuestionsEditorProps extends Pick<DraftViewProps, 'content' | 'onChange'> {
  /** The questions of a draft that will not be saved. A saved set has none, so nothing there can be left out. */
  leftOut?: string[];
}

/** Opening questions and check-ins, as a draft and as a saved set. */
export function QuestionsEditor({ content, leftOut, onChange }: QuestionsEditorProps) {
  const set = asQuestions(content);
  const rows = rowsOf(set, leftOut ?? []);
  if (!onChange) return <QuestionsText rows={rows} />;
  return <QuestionsFields title={set.title} rows={rows} isDraft={leftOut !== undefined} onChange={onChange} />;
}

// To be read.

function QuestionsText({ rows: { hooks, checkIns } }: { rows: QuestionRows }) {
  return (
    <div className="plan-text">
      <TextSection title="Opening questions" name="Opening question" rows={hooks}>
        {({ howToUse, listenFor }) => (
          <>
            <Written label="How to run it" text={howToUse} />
            <Written label="Listen for" text={listenFor} />
          </>
        )}
      </TextSection>
      <TextSection title="Check-in questions" name="Check-in" rows={checkIns}>
        {(checkIn, place) => <CheckInText checkIn={checkIn} place={place} />}
      </TextSection>
    </div>
  );
}

interface TextSectionProps<T> {
  title: string;
  name: string;
  rows: Row<T>[];
  children(question: T, place: number): ReactNode;
}

function TextSection<T extends HookEdit | CheckInEdit>({ title, name, rows, children }: TextSectionProps<T>) {
  const id = useId();
  if (rows.length === 0) return null;
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {rows.map(({ item, kept }, i) => (
        <div key={i} className={kept ? 'plan-part' : 'plan-part plan-left-out'}>
          <div className="plan-row-head">
            <h3>
              {name} {i + 1}
            </h3>
            {!kept && <p>Left out</p>}
          </div>
          <p className="plan-written plan-question">{item.question}</p>
          {children(item, i + 1)}
        </div>
      ))}
    </section>
  );
}

function CheckInText({ checkIn, place }: { checkIn: CheckInEdit; place: number }) {
  const choices = choicesOf(checkIn, rightPlace(checkIn));
  const isPicked = choices.some(({ right }) => right);
  const same = sameChoices(checkIn);
  return (
    <>
      {choices.length > 0 && (
        <ol type="A">
          {choices.map(({ text, right }, i) => (
            <li key={i}>
              {right ? (
                <>
                  <strong>{text}</strong> <span className="plan-right">✓ Right answer</span>
                </>
              ) : (
                text
              )}
            </li>
          ))}
        </ol>
      )}
      {!isPicked && <Written label="Answer" text={checkIn.answer} />}
      {choices.length > 0 && !isPicked && <p className="plan-pick">{pickOne(place)}</p>}
      {same && <p className="plan-pick">{same}</p>}
      <Written label="Why" text={checkIn.explanation} />
    </>
  );
}

/** In the words of the main process, which says it when there is no answer at all. */
const pickOne = (place: number) => `Check-in ${place}: choose the right answer.`;

// To be changed.

interface QuestionsFieldsProps {
  title: string;
  rows: QuestionRows;
  isDraft: boolean;
  onChange(next: DraftEdit): void;
}

function QuestionsFields({ title, rows, isDraft, onChange }: QuestionsFieldsProps) {
  const set = (patch: Partial<QuestionRows>) => onChange(fromRows(title, { ...rows, ...patch }));
  return (
    // Its fields look like those of the lab editor.
    <div className="lab-editor plan-editor">
      <ShortText label="Title of the question set" value={title} onChange={(next) => onChange(fromRows(next, rows))} />
      <FieldsSection
        title="Opening questions"
        name="Opening question"
        rows={rows.hooks}
        onChange={(hooks) => set({ hooks })}
        blank={BLANK_HOOK}
        max={MAX.hooks}
        isDraft={isDraft}
      >
        {(hook, { change }) => <HookFields hook={hook} change={change} />}
      </FieldsSection>
      <FieldsSection
        title="Check-in questions"
        name="Check-in"
        rows={rows.checkIns}
        onChange={(checkIns) => set({ checkIns })}
        blank={BLANK_CHECK_IN}
        max={MAX.checkIns}
        isDraft={isDraft}
      >
        {(checkIn, { change, place }) => <CheckInFields checkIn={checkIn} change={change} place={place} />}
      </FieldsSection>
    </div>
  );
}

interface FieldsSectionProps<T> {
  title: string;
  name: string;
  rows: Row<T>[];
  onChange(rows: Row<T>[]): void;
  blank: T;
  max: number;
  isDraft: boolean;
  children(question: T, row: { change(next: T): void; place: number }): ReactNode;
}

function FieldsSection<T extends HookEdit | CheckInEdit>(props: FieldsSectionProps<T>) {
  const { title, name, rows, onChange, blank, max, isDraft, children } = props;
  const id = useId();
  const keep = (index: number, kept: boolean) => onChange(rows.map((row, i) => (i === index ? { ...row, kept } : row)));
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <PlanRows
        items={rows}
        onChange={onChange}
        blank={{ item: blank, kept: true }}
        name={name}
        max={max}
        level={3}
        aside={({ kept }, index) =>
          isDraft && (
            <label className="check">
              <input type="checkbox" checked={kept} onChange={(event) => keep(index, event.target.checked)} />
              Keep
            </label>
          )
        }
        askFirst={({ item }) => isWritten(item)}
      >
        {({ item, kept }, { change, index }) => (
          <div className={kept ? undefined : 'plan-left-out'}>
            {children(item, { change: (next) => change({ item: next, kept }), place: index + 1 })}
          </div>
        )}
      </PlanRows>
    </section>
  );
}

function HookFields({ hook, change }: { hook: HookEdit; change(next: HookEdit): void }) {
  return (
    <>
      <LongText label="Question" value={hook.question} onChange={(question) => change({ ...hook, question })} />
      <LongText label="How to run it" value={hook.howToUse} onChange={(howToUse) => change({ ...hook, howToUse })} />
      <LongText label="Listen for" value={hook.listenFor} onChange={(listenFor) => change({ ...hook, listenFor })} />
    </>
  );
}

const BLANK_CHOICE: Choice = { text: '', right: false };

function CheckInFields({ checkIn, change, place }: { checkIn: CheckInEdit; change(next: CheckInEdit): void; place: number }) {
  const radios = useId();
  const [remembered, setRemembered] = useState(() => startOf(checkIn));
  const choices = choicesOf(checkIn, remembered.right);
  const same = sameChoices(checkIn);
  const isOpen = choices.length === 0;
  const mustPick = !isOpen && !choices.some((choice) => choice.right);
  const changeChoices = (next: Choice[]) => {
    const { checkIn: changed, ...rest } = withChoices(checkIn, next, remembered.written);
    setRemembered(rest);
    change(changed);
  };
  return (
    <>
      <LongText label="Question" value={checkIn.question} onChange={(question) => change({ ...checkIn, question })} />
      {isOpen && <LongText label="Answer" value={checkIn.answer} onChange={(answer) => change({ ...checkIn, answer })} />}
      <div className="plan-choices">
        <PlanRows
          items={choices}
          onChange={changeChoices}
          blank={BLANK_CHOICE}
          name="Choice"
          of={`check-in ${place}`}
          max={MAX.choices}
          lettered
          level={4}
          aside={(choice, index) => (
            <label className="check">
              <input
                type="radio"
                name={radios}
                checked={choice.right}
                onChange={() => changeChoices(choices.map((each, i) => ({ ...each, right: i === index })))}
              />
              Right answer
            </label>
          )}
        >
          {(choice, row) => (
            <textarea
              rows={1}
              aria-label={`Text of ${row.label}`}
              value={choice.text}
              onChange={(event) => row.change({ ...choice, text: event.target.value })}
            />
          )}
        </PlanRows>
        {/* It is always there, because only a change inside it is read out. */}
        <div role="status">
          {mustPick && (
            <>
              <Written label="Answer" text={checkIn.answer} />
              <p className="plan-pick">
                {pickOne(place)}
                {checkIn.answer && ' Picking one replaces the answer above.'}
              </p>
            </>
          )}
          {same && <p className="plan-pick">{same}</p>}
        </div>
      </div>
      <LongText label="Why" value={checkIn.explanation} onChange={(explanation) => change({ ...checkIn, explanation })} />
    </>
  );
}
