// The scores and missing work of a sheet. She can take any of them off and put them back, and change none.
import { kept } from '../../../../shared/conference/choose';
import { MISSING_LISTED, shortDay, type SheetContent } from '../../../../shared/conference/draft';
import type { ConferenceSheet } from '../../../../shared/contract/conference';
import { TrendChart } from './TrendChart';

type Entry = { assignmentId: string; title: string; day: string; percent?: number };

interface Props {
  available: ConferenceSheet['available'];
  content: SheetContent;
  onChange(next: Partial<SheetContent>): void;
}

export function SheetScores({ available, content, onChange }: Props) {
  return (
    <>
      <fieldset className="conf-part">
        <legend>Grades over time</legend>
        {available.trend.length === 0 && <p className="help">No final scores yet.</p>}
        {content.trend.length > 0 && <TrendChart trend={content.trend} />}
        {available.trend.length > 0 && content.trend.length === 0 && (
          <p className="help">Every score is off the sheet, so the page has no chart.</p>
        )}
        <Ticks list={available.trend} chosen={content.trend} onChange={(trend) => onChange({ trend })} />
      </fieldset>
      <fieldset className="conf-part">
        <legend>Missing work</legend>
        {available.missing.length === 0 && <p className="help">None</p>}
        {available.missing.length > 0 && content.missing.length === 0 && (
          <p className="help">All of it is off the sheet, so the page says nothing about missing work.</p>
        )}
        <Ticks list={available.missing} chosen={content.missing} onChange={(missing) => onChange({ missing })} />
        {content.missing.length > MISSING_LISTED && (
          <p className="help">
            The page lists the last {MISSING_LISTED}, and says how many there are before those.
          </p>
        )}
      </fieldset>
    </>
  );
}

function Ticks<T extends Entry>({ list, chosen, onChange }: { list: T[]; chosen: T[]; onChange(next: T[]): void }) {
  const flags = kept(list, chosen) ?? [];
  return (
    <ul className="conf-ticks">
      {list.map(({ assignmentId, title, day, percent }, i) => (
        <li key={assignmentId}>
          <label className="check">
            <input
              type="checkbox"
              checked={flags[i] ?? false}
              onChange={(event) => onChange(list.filter((_, at) => (at === i ? event.target.checked : flags[at])))}
            />
            <span>
              {title}, {shortDay(day)}
              {percent !== undefined && `: ${percent}%`}
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}
