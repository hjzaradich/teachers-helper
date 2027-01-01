import { useId, useState } from 'react';
import { SEGMENT_KINDS } from '../../../../shared/draft-formats';
import { SEGMENT_WORDS } from '../../../../shared/plans/words';
import { Field } from '../../components/Field';
import type { DraftViewProps } from '../handoff/DraftViews';
import { SelectField } from '../labs/fields';
import { listOf, Rows } from '../labs/Rows';
import { LongText, ShortText } from './fields';
import {
  asOutline,
  BLANK_CHECK_IN,
  BLANK_DAY,
  BLANK_SEGMENT,
  linesOf,
  minutesFrom,
  minutesOf,
  startsOf,
  totalText,
  type CheckInEdit,
  type DayEdit,
  type OutlineEdit,
  type SegmentEdit,
} from './outline-edit';
import { PlanRows } from './PlanRows';

// As many as the schema of an outline allows.
const MAX = { objectives: 8, days: 10, segments: 15, checkIns: 8 };

/** An outline by day, as a draft and as a saved one. `input` says how long her class is, if anything does. */
export function OutlineEditor({ content, input, onChange }: Pick<DraftViewProps, 'content' | 'input' | 'onChange'>) {
  const outline = asOutline(content);
  const classMinutes = classMinutesIn(input);
  if (!onChange) return <OutlineText outline={outline} classMinutes={classMinutes} />;
  // Nothing of an outline can be left out.
  const change = (next: OutlineEdit) => onChange({ content: next, leftOut: [] });
  return <OutlineFields outline={outline} classMinutes={classMinutes} onChange={change} />;
}

function classMinutesIn(input: unknown): number | null {
  const minutes = (input as { classMinutes?: unknown } | null | undefined)?.classMinutes;
  return typeof minutes === 'number' ? minutes : null;
}

interface OutlineProps {
  outline: OutlineEdit;
  classMinutes: number | null;
}

// To be read.

function OutlineText({ outline, classMinutes }: OutlineProps) {
  const id = useId();
  return (
    <div className="plan-text">
      <p>Topic: {outline.topic}</p>
      <p className="plan-written">{outline.summary}</p>
      <section className="panel" aria-labelledby={id}>
        <h2 id={id}>Students will be able to</h2>
        <ul>
          {outline.objectives.map((objective, i) => (
            <li key={i}>{objective}</li>
          ))}
        </ul>
      </section>
      {outline.days.map((day, i) => (
        <DayText key={i} day={day} index={i} classMinutes={classMinutes} />
      ))}
    </div>
  );
}

function DayText({ day: { title, segments }, index, classMinutes }: { day: DayEdit; index: number; classMinutes: number | null }) {
  const id = useId();
  const starts = startsOf(segments);
  return (
    <section className="panel" aria-labelledby={id}>
      {/* Claude often puts the number in the title itself. */}
      <h2 id={id}>{/^day\s*\d/i.test(title) ? title : `Day ${index + 1}: ${title}`}</h2>
      <p className="help">{totalText(segments, classMinutes)}</p>
      {segments.map((segment, i) => (
        <div key={i} className="plan-part">
          <h3>
            {starts[i]}–{starts[i]! + minutesOf(segment)} min{segment.kind && ` · ${SEGMENT_WORDS[segment.kind]}`} · {segment.title}
          </h3>
          <Written label="You do" text={segment.teacherDoes} />
          <Written label="Students do" text={segment.studentsDo} />
          <Written label="Needed" text={segment.uses.join(', ')} />
          {segment.checkIns.map(({ question, answer, misconception }, j) => (
            <div key={j} className="plan-check-in">
              <Written label="Check-in" text={question} />
              <Written label="Answer" text={answer} />
              <Written label="What it brings out" text={misconception} />
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

function Written({ label, text }: { label: string; text: string }) {
  return (
    text && (
      <p className="plan-written">
        <strong>{label}:</strong> {text}
      </p>
    )
  );
}

// To be changed.

function OutlineFields({ outline, classMinutes, onChange }: OutlineProps & { onChange(next: OutlineEdit): void }) {
  const aboutId = useId();
  const goalsId = useId();
  const set = (patch: Partial<OutlineEdit>) => onChange({ ...outline, ...patch });
  return (
    // Its fields look like those of the lab editor.
    <div className="lab-editor plan-editor">
      <section className="panel" aria-labelledby={aboutId}>
        <h2 id={aboutId}>About this lesson</h2>
        <ShortText label="Title" value={outline.title} onChange={(title) => set({ title })} />
        <ShortText label="Topic" value={outline.topic} onChange={(topic) => set({ topic })} />
        <LongText label="Summary" value={outline.summary} onChange={(summary) => set({ summary })} />
      </section>
      <section className="panel" aria-labelledby={goalsId}>
        <h2 id={goalsId}>Students will be able to</h2>
        <Rows
          plain
          {...listOf(outline.objectives, (objectives) => set({ objectives }), '')}
          name="Goal"
          path="objectives"
          max={MAX.objectives}
        >
          {(goal, { change, label }) => <LongText label={label} value={goal} onChange={change} />}
        </Rows>
      </section>
      <div className="panel">
        <PlanRows
          items={outline.days}
          onChange={(days) => set({ days })}
          blank={BLANK_DAY}
          name="Day"
          max={MAX.days}
          level={2}
          aside={({ segments }) => <p>{totalText(segments, classMinutes)}</p>}
          askFirst={(day) => day.title.trim() !== '' || day.segments.some(isWritten)}
        >
          {(day, { change, label }) => <DayFields day={day} change={change} label={label} />}
        </PlanRows>
      </div>
    </div>
  );
}

const isWritten = ({ title, teacherDoes, studentsDo, uses, checkIns }: SegmentEdit): boolean =>
  uses.length + checkIns.length > 0 || [title, teacherDoes, studentsDo].some((text) => text.trim() !== '');

function DayFields({ day, change, label }: { day: DayEdit; change(next: DayEdit): void; label: string }) {
  const starts = startsOf(day.segments);
  return (
    <>
      <ShortText label="Title of the day" value={day.title} onChange={(title) => change({ ...day, title })} />
      <PlanRows
        items={day.segments}
        onChange={(segments) => change({ ...day, segments })}
        blank={BLANK_SEGMENT}
        name="Part"
        of={label}
        max={MAX.segments}
        level={3}
        aside={(segment, i) => (
          <p>
            Minutes {starts[i]} to {starts[i]! + minutesOf(segment)}
          </p>
        )}
        askFirst={isWritten}
      >
        {(segment, row) => <SegmentFields segment={segment} change={row.change} label={row.label} />}
      </PlanRows>
    </>
  );
}

function SegmentFields({ segment, change, label }: { segment: SegmentEdit; change(next: SegmentEdit): void; label: string }) {
  const set = (patch: Partial<SegmentEdit>) => change({ ...segment, ...patch });
  const kinds = SEGMENT_KINDS.map((kind) => ({ value: kind, label: SEGMENT_WORDS[kind] }));
  return (
    <>
      <ShortText label="Title" value={segment.title} onChange={(title) => set({ title })} />
      <div className="lab-line">
        <div className="lab-number">
          <Field
            type="text"
            inputMode="numeric"
            label="Minutes"
            value={String(segment.minutes)}
            onChange={(typed) => set({ minutes: minutesFrom(typed) })}
          />
        </div>
        <SelectField<SegmentEdit['kind']>
          label="Kind"
          value={segment.kind}
          options={segment.kind === '' ? [{ value: '', label: 'Choose one' }, ...kinds] : kinds}
          onChange={(kind) => set({ kind })}
        />
      </div>
      <LongText label="You do" value={segment.teacherDoes} onChange={(teacherDoes) => set({ teacherDoes })} />
      <LongText label="Students do" value={segment.studentsDo} onChange={(studentsDo) => set({ studentsDo })} />
      <NeededField uses={segment.uses} onChange={(uses) => set({ uses })} />
      <PlanRows
        items={segment.checkIns}
        onChange={(checkIns) => set({ checkIns })}
        blank={BLANK_CHECK_IN}
        name="Check-in"
        of={label}
        max={MAX.checkIns}
        level={4}
        askFirst={(checkIn) => Object.values(checkIn).some((text: string) => text.trim() !== '')}
      >
        {(checkIn, row) => <CheckInFields checkIn={checkIn} change={row.change} />}
      </PlanRows>
    </>
  );
}

/** Keeps the empty line she has just begun, which is not yet a thing that is needed. */
function NeededField({ uses, onChange }: { uses: string[]; onChange(next: string[]): void }) {
  const [typed, setTyped] = useState('');
  const saved = uses.join('\n');
  return (
    <LongText
      label="Needed, one thing on each line"
      value={linesOf(typed).join('\n') === saved ? typed : saved}
      onChange={(text) => {
        setTyped(text);
        onChange(linesOf(text));
      }}
    />
  );
}

function CheckInFields({ checkIn, change }: { checkIn: CheckInEdit; change(next: CheckInEdit): void }) {
  return (
    <>
      <LongText label="Question" value={checkIn.question} onChange={(question) => change({ ...checkIn, question })} />
      <LongText label="Answer" value={checkIn.answer} onChange={(answer) => change({ ...checkIn, answer })} />
      <ShortText
        label="What it brings out"
        help="A mistake or idea to listen for. You can leave it empty."
        value={checkIn.misconception}
        onChange={(misconception) => change({ ...checkIn, misconception })}
      />
    </>
  );
}
