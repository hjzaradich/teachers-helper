import { useId, type KeyboardEvent, type RefObject } from 'react';
import { Link } from 'react-router';
import type { SearchHit } from '../../../../shared/contract/library';
import { marks, plain } from '../../../../shared/library/match';
import { ErrorText } from '../../components/ErrorText';
import { FILE_HELP, useFileRow } from './useFileRow';
import { filesText } from './useLibrary';

interface SearchResultsProps {
  /** What these were found for. */
  query: string;
  hits: SearchHit[];
  more: boolean;
  stillReading: number;
  list: RefObject<HTMLUListElement | null>;
  /** Up from the first result. */
  onLeave(): void;
}

/** The files that were found. The arrow keys go from one to the next. */
export function SearchResults({ query, hits, more, stillReading, list, onLeave }: SearchResultsProps) {
  const helpId = useId();

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault(); // it would scroll the page
    const item = (event.target as Element).closest('li');
    const next = event.key === 'ArrowDown' ? item?.nextElementSibling : item?.previousElementSibling;
    if (next) (next as HTMLElement).focus();
    else if (event.key === 'ArrowUp') onLeave();
  };

  return (
    <>
      <p role="status">{countText(hits.length, more)}</p>
      {/* Not read out: it changes every few seconds. */}
      {stillReading > 0 && <p className="quiet">Still reading {filesText(stillReading)}. More may turn up.</p>}
      {hits.length > 0 && (
        <>
          <p className="help" id={helpId}>
            {FILE_HELP}
          </p>
          <ul className="rows files" aria-label="Files found" ref={list} onKeyDown={onKeyDown}>
            {hits.map((hit) => (
              <Result key={hit.materialId} hit={hit} query={query} helpId={helpId} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function countText(count: number, more: boolean): string {
  if (more) return `More than ${filesText(count)} found. Type another word to find fewer.`;
  if (count > 0) return `${filesText(count)} found.`;
  return 'No files found. Only PDF, Word, PowerPoint, text and web page files are searched inside. Others are found by name.';
}

function Result({ hit, query, helpId }: { hit: SearchHit; query: string; helpId: string }) {
  const { error, row } = useFileRow(hit.materialId, helpId);
  const hasPhrase = (text: string | null) => text !== null && plain(text).includes(plain(query));
  // With the whole phrase in the text, single words of it in the name would only distract, such as every "a".
  const markName = hasPhrase(hit.name) || !hasPhrase(hit.snippet);
  return (
    <li {...row}>
      <div className="row">
        <span className="file">
          {markName ? <Marked text={hit.name} query={query} /> : hit.name}
        </span>
        <Link to={`/teaching/units/${hit.unitId}`} draggable={false}>
          {hit.unitName}
        </Link>
      </div>
      {hit.snippet !== null && (
        <p className="snippet">
          <Marked text={hit.snippet} query={query} />
        </p>
      )}
      <ErrorText text={error} />
    </li>
  );
}

/** The text with what she looks for marked. Split here, because a file can hold HTML of its own. */
function Marked({ text, query }: { text: string; query: string }) {
  let done = 0;
  const parts = marks(text, query).map(({ start, end }) => {
    const before = text.slice(done, start);
    done = end;
    return (
      <span key={start}>
        {before}
        <mark>{text.slice(start, end)}</mark>
      </span>
    );
  });
  return (
    <>
      {parts}
      {text.slice(done)}
    </>
  );
}
