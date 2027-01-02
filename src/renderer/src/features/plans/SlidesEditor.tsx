import { useId, useState } from 'react';
import type { DraftViewProps } from '../handoff/DraftViews';
import { LinesField, LongText, ShortText, Written } from './fields';
import { PlanRows } from './PlanRows';
import {
  asDeck,
  BLANK_SLIDE,
  hasTitleLayout,
  isWritten,
  onOneLine,
  withCell,
  type DeckEdit,
  type SlideEdit,
  type TableEdit,
} from './slide-edit';
import { SlideFile } from './SlideFile';
import './style.css';
import './slides.css';

// As many as the schema of a deck allows.
const MAX_SLIDES = 40;

const KIND_WORDS: Record<SlideEdit['kind'], string> = { title: 'Title slide', content: '', question: 'Question' };

/** The slides of a draft, each as a small picture. Once they are approved, what she goes on with is a file. */
export function SlidesEditor({ content, unitId, becameId, onChange }: Pick<DraftViewProps, 'content' | 'unitId' | 'becameId' | 'onChange'>) {
  const deck = asDeck(content);
  const [openedAs] = useState(becameId);
  return (
    <div className="plan-slides">
      {becameId === null ? (
        <p>
          When you approve these slides, the app makes a PowerPoint file and puts it in the folder of the unit. After
          that, you change them in PowerPoint or Keynote.
        </p>
      ) : (
        <SlideFile unitId={unitId} path={becameId} isNew={openedAs !== becameId} />
      )}
      {onChange ? (
        // Nothing of a deck can be left out.
        <DeckFields deck={deck} onChange={(next) => onChange({ content: next, leftOut: [] })} />
      ) : (
        deck.slides.map((slide, i) => <SlideText key={i} slide={slide} name={`Slide ${i + 1}`} />)
      )}
    </div>
  );
}

/** What students will see, laid out about as in the file. So it never has the answer, notes or picture idea. */
function SlidePicture({ slide }: { slide: SlideEdit }) {
  const { title, bullets, tables } = slide;
  return (
    <div className="plan-picture">
      <div className={hasTitleLayout(slide) ? 'plan-paper plan-paper-title' : 'plan-paper'}>
        <p>{title}</p>
        {bullets.length > 0 && (
          <ul>
            {bullets.map((bullet, i) => (
              <li key={i}>{bullet}</li>
            ))}
          </ul>
        )}
        {tables.map(({ columns, rows }, i) => (
          <table key={i}>
            <thead>
              <tr>
                {columns.map((column, j) => (
                  <th key={j}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, j) => (
                <tr key={j}>
                  {row.map((cell, k) => (
                    <td key={k}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </div>
  );
}

const NOTES_ONLY = 'Only in your notes';

// To be read.

function SlideText({ slide, name }: { slide: SlideEdit; name: string }) {
  const id = useId();
  const { kind, answer, notes, pictureIdea } = slide;
  return (
    <section className="panel plan-text" aria-labelledby={id}>
      <div className="plan-row-head">
        <h2 id={id}>{name}</h2>
        <p>{KIND_WORDS[kind]}</p>
      </div>
      <div className="plan-slide">
        <SlidePicture slide={slide} />
        {(answer || notes || pictureIdea) && (
          <div className="plan-slide-notes">
            <h3>{NOTES_ONLY}</h3>
            <Written label="Answer" text={answer} />
            <Written label="Notes" text={notes} />
            <Written label="Picture idea" text={pictureIdea} />
          </div>
        )}
      </div>
    </section>
  );
}

// To be changed.

function DeckFields({ deck, onChange }: { deck: DeckEdit; onChange(next: DeckEdit): void }) {
  return (
    // Its fields look like those of the lab editor.
    <div className="lab-editor plan-editor">
      <ShortText
        label="Title of the deck"
        help="The PowerPoint file gets this name."
        value={deck.title}
        onChange={(title) => onChange({ ...deck, title })}
      />
      <PlanRows
        items={deck.slides}
        onChange={(slides) => onChange({ ...deck, slides })}
        blank={BLANK_SLIDE}
        name="Slide"
        max={MAX_SLIDES}
        level={2}
        aside={({ kind }) => <p>{KIND_WORDS[kind]}</p>}
        askFirst={isWritten}
      >
        {(slide, { change }) => <SlideFields slide={slide} change={change} />}
      </PlanRows>
    </div>
  );
}

function SlideFields({ slide, change }: { slide: SlideEdit; change(next: SlideEdit): void }) {
  const notesId = useId();
  const set = (patch: Partial<SlideEdit>) => change({ ...slide, ...patch });
  return (
    <div className="plan-slide">
      <div>
        {/* The fields say the same. */}
        <div aria-hidden="true">
          <SlidePicture slide={slide} />
        </div>
        <ShortText label="Title" value={slide.title} onChange={(title) => set({ title })} />
        <LinesField
          label="Text, one point on each line"
          lines={slide.bullets.map(onOneLine)}
          onChange={(bullets) => set({ bullets })}
        />
      </div>
      <div className="plan-slide-notes" role="group" aria-labelledby={notesId}>
        <h3 id={notesId}>{NOTES_ONLY}</h3>
        <LongText label="Answer" value={slide.answer} onChange={(answer) => set({ answer })} />
        <LongText label="Notes" value={slide.notes} onChange={(notes) => set({ notes })} />
        <LongText label="Picture idea" value={slide.pictureIdea} onChange={(pictureIdea) => set({ pictureIdea })} />
      </div>
      {slide.tables.map((table, i) => (
        <TableFields
          key={i}
          table={table}
          change={(next) => set({ tables: slide.tables.map((old, j) => (j === i ? next : old)) })}
        />
      ))}
    </div>
  );
}

function TableFields({ table, change }: { table: TableEdit; change(next: TableEdit): void }) {
  const cell = (label: string, text: string, row: number | null, column: number) => (
    <textarea
      rows={1}
      aria-label={label}
      value={text}
      onChange={(event) => change(withCell(table, row, column, event.target.value))}
    />
  );
  return (
    <table className="plan-slide-table">
      <caption>Table</caption>
      <thead>
        <tr>
          {table.columns.map((column, j) => (
            <th key={j}>{cell(`Heading of column ${j + 1}`, column, null, j)}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, i) => (
          <tr key={i}>
            {row.map((text, j) => (
              <td key={j}>{cell(`Row ${i + 1}, column ${j + 1}`, text, i, j)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
