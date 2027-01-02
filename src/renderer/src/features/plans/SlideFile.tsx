import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { useLibrary } from '../library/useLibrary';
import { nameOfFile, placeOfFile } from './slide-edit';

/**
 * The file that approved slides became, at `path` inside the library folder. `isNew` is true if it was made while she
 * was on the page. The library can then be a while behind, so nothing is wrong until it has had the file once.
 */
export function SlideFile({ unitId, path, isNew }: { unitId: string | null; path: string; isNew: boolean }) {
  const library = useLibrary().data;
  const { unit, file } = library ? placeOfFile(library, unitId, path) : {};
  const [expected, setExpected] = useState(!isNew);
  const [gone, setGone] = useState(false);
  const { error, run } = useAction();

  const isThere = file !== undefined;
  useEffect(() => {
    if (isThere) setExpected(true);
  }, [isThere]);

  const isMissing = library !== undefined && !isThere && expected;
  useEffect(() => {
    if (!isMissing) return;
    let left = false;
    // The list can be older than the file, so the folder is looked through before she is told that it is not there.
    const look = async () => {
      await invoke('library:rescan', undefined);
      const now = await invoke('library:get', undefined);
      if (!left) setGone(!placeOfFile(now, unitId, path).file);
    };
    look().catch(() => {}); // the folder is away, so nobody can say
    return () => {
      left = true;
      setGone(false);
    };
  }, [isMissing, unitId, path]);

  const name = nameOfFile(path);
  const unitLink = unit ? <Link to={`/teaching/units/${unit.id}`}>{unit.name}</Link> : <Link to="/teaching/units">Teaching</Link>;
  if (isMissing && gone) {
    return (
      <p>
        “{name}” is no longer where the app put it. It may have been moved, renamed or deleted. Look in {unitLink}.
      </p>
    );
  }
  return (
    <>
      <p>These slides are now a PowerPoint file, “{name}”. Make any more changes in PowerPoint or Keynote.</p>
      {file && (
        <div className="plan-actions">
          <button type="button" onClick={() => void run(() => invoke('library:open', { materialId: file.id }))}>
            Open
          </button>
          <button type="button" onClick={() => void run(() => invoke('library:reveal', { materialId: file.id }))}>
            Show in Finder
          </button>
        </div>
      )}
      <ErrorText text={error} />
    </>
  );
}
