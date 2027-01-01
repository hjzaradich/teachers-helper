import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';

export function ShowLibrary() {
  const { error, run } = useAction();
  return (
    <>
      <button type="button" onClick={() => void run(() => invoke('library:reveal', { library: true }))}>
        Show library in Finder
      </button>
      <ErrorText text={error} />
    </>
  );
}
