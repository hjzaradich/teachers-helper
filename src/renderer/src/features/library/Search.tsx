import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { MAX_SEARCH } from '../../../../shared/contract/library';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { SearchResults } from './SearchResults';
import { useSearch, useSearchText } from './useSearch';

/** Navigating to all units with this state puts the focus in the field. */
export const SEARCH_FILES = { show: 'search' };

/** The field, and below it what was found. With an empty field, `children` is there instead. */
export function Search({ children }: { children: ReactNode }) {
  const [text, setText] = useSearchText();
  const { found, error } = useSearch(text);
  const field = useFocusOnRequest();
  const results = useRef<HTMLUListElement>(null);
  const errorId = useId();

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    // Not to what was found for an earlier text: it is about to go.
    if (found?.query === text.trim()) (results.current?.firstElementChild as HTMLElement | null)?.focus();
  };

  return (
    <>
      <div className="search-files">
        <Field
          label="Search inside files"
          type="search"
          maxLength={MAX_SEARCH}
          ref={field}
          value={text}
          onChange={setText}
          onKeyDown={onKeyDown}
          errorId={error ? errorId : undefined}
        />
        <ErrorText text={error} id={errorId} />
      </div>
      {found && <SearchResults found={found} list={results} onLeave={() => field.current?.focus()} />}
      {/* Only out of sight, so that a name she has half typed there stays. */}
      <div hidden={found !== null}>{children}</div>
    </>
  );
}

/** Also when the page is open already. */
function useFocusOnRequest() {
  const { state, key } = useLocation();
  const asked = (state as typeof SEARCH_FILES | null)?.show === SEARCH_FILES.show;
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!asked) return;
    field.current?.focus();
    field.current?.select();
  }, [asked, key]);
  return field;
}
