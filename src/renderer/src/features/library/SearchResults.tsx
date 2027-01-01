import { useId, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type RefObject } from 'react';
import { Link } from 'react-router';
import type { SearchHit } from '../../../../shared/contract/library';
import { marks, plain } from '../../../../shared/library/match';
import { ErrorText } from '../../components/ErrorText';
import { FILE_HELP, useFileRow } from './useFileRow';
import { filesText } from './useLibrary';
import type { Found } from './useSearch';

const LOOKING = 'Your library is still being looked through. More may turn up.';

interface SearchResultsProps {
  found: Found;
  list: RefObject<HTMLUListElement | null>;
  /** Up from the first result, or the last one has gone. */
  onLeave(): void;
}

/** The files that were found. The arrow keys go from one to the next. */
export function SearchResults({ found, list, onLeave }: SearchResultsProps) {
  const { query, hits } = found;
  const helpId = useId();
  const keepFocus = useKeptFocus(hits, list, onLeave);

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
      <p role="status">{countText(found)}</p>
      {/* Not read out: it can change every few seconds. */}
      {reasons(found).map((reason) => (
        <p key={reason} className="quiet">
          {reason}
        </p>
      ))}
      {hits.length > 0 && (
        <>
          <p className="help" id={helpId}>
            {FILE_HELP}
          </p>
          <ul className="rows files" aria-label="Files found" ref={list} onKeyDown={onKeyDown} {...keepFocus}>
            {hits.map((hit) => (
              <Result key={hit.materialId} hit={hit} query={query} helpId={helpId} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** When the file that has the focus is no longer found, the one in its place gets it, or else the field. */
function useKeptFocus(hits: SearchHit[], list: SearchResultsProps['list'], onLeave: () => void) {
  const focused = useRef<{ id: string; index: number } | null>(null);
  useLayoutEffect(() => {
    if (!focused.current) return;
    const { id, index } = focused.current;
    const now = hits.findIndex(({ materialId }) => materialId === id);
    if (now >= 0) {
      focused.current.index = now;
      return;
    }
    focused.current = null;
    const next = list.current?.children[Math.min(index, hits.length - 1)] as HTMLElement | undefined;
    if (next) next.focus();
    else onLeave();
  }, [hits, list, onLeave]);

  return {
    onFocus: ({ target, currentTarget }: FocusEvent) => {
      const index = [...currentTarget.children].findIndex((item) => item.contains(target));
      focused.current = { id: hits[index].materialId, index };
    },
    onBlur: ({ target }: FocusEvent) => {
      // When she goes to another window, it still has the focus in this one.
      if (document.activeElement !== target) focused.current = null;
    },
  };
}

function countText({ hits: { length: count }, more, incomplete, looking, stillReading, readerDown }: Found): string {
  if (more) return `More than ${filesText(count)} found. Type another word to find fewer.`;
  if (count > 0) return `${filesText(count)} found.`;
  if (looking) return LOOKING;
  if (readerDown) return 'No files found by name.';
  if (incomplete) return 'No files found by name yet.';
  if (stillReading > 0) return 'No files found yet.';
  return 'No files found. Only PDF, newer Word and PowerPoint (.docx, .pptx), text and web page files are searched inside. Scans, older files and files with a password are found by name.';
}

/** Why files can be missing from the list. */
function reasons({ hits, incomplete, looking, stillReading, readerDown, notRead }: Found): string[] {
  const all: string[] = [];
  if (looking && hits.length > 0) all.push(LOOKING);
  if (readerDown) all.push('Files can only be found by name right now. Quit and reopen the app to search inside them.');
  if (incomplete) all.push('The text inside your files is still being searched. More may turn up.');
  else if (stillReading > 0) all.push(`Still reading ${filesText(stillReading)}. More may turn up.`);
  // Before the first look at the disk, no file has been asked for.
  if (notRead > 0 && !looking) {
    all.push(`${filesText(notRead)} could not be read yet, so ${notRead === 1 ? 'it' : 'they'} can only be found by name.`);
  }
  return all;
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
        <span className="place">
          <Link to={`/teaching/units/${hit.unitId}`} draggable={false}>
            {hit.unitName}
          </Link>
          <span className="quiet"> in {hit.courseName}</span>
        </span>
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
