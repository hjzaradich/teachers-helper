import { shortDay, SHEET_LIMITS } from '../../../../shared/conference/draft';
import type { Sample } from '../../../../shared/contract/samples';
import { useThumb } from '../samples/use-thumb';

interface Props {
  samples: Sample[];
  chosen: string[];
  onChange(next: string[]): void;
}

/** All of the student's, of which two can be on the sheet, in the order she chose them. */
export function SheetSamples({ samples, chosen, onChange }: Props) {
  const isFull = chosen.length >= SHEET_LIMITS.samples;
  return (
    <fieldset className="conf-part">
      <legend>Work samples</legend>
      <p className="help">
        {samples.length === 0
          ? 'This student has none. They are added on the page of the student.'
          : samples.length <= SHEET_LIMITS.samples
            ? 'The titles are printed under the pictures.'
            : isFull
              ? 'Two are on the sheet. To choose another, take one off. The titles are printed under the pictures.'
              : 'Choose up to two. The titles are printed under the pictures.'}
      </p>
      <ul className="conf-samples">
        {samples.map((sample) => {
          const on = chosen.includes(sample.id);
          return (
            <li key={sample.id}>
              <label>
                <Picture sample={sample} />
                <span className="check">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!on && isFull}
                    onChange={() => onChange(on ? chosen.filter((id) => id !== sample.id) : [...chosen, sample.id])}
                  />
                  <span>
                    {sample.title}, {shortDay(sample.day)}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

function Picture({ sample }: { sample: Sample }) {
  const shown = useThumb(sample);
  return (
    <span className="conf-thumb">
      {shown === 'failed' && 'The picture cannot be shown. Only the title is printed.'}
      {/* Not to be dragged: that would put a readable copy on the desktop. */}
      {shown && shown !== 'failed' && <img src={shown.url} alt="" draggable={false} />}
    </span>
  );
}
