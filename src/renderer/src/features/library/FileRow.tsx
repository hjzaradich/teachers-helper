import { useEffect, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { Material, MaterialKind } from '../../../../shared/contract/library';
import { KIND_LABELS } from '../../../../shared/library/kinds';
import { invoke, messageOf } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';

/** One file. The row itself takes the keys that Finder has for a file. `helpId` names the text that tells her. */
export function FileRow({ material, helpId }: { material: Material; helpId: string }) {
  const { id, name, path } = material;
  const { error, run } = useAction();
  const inFolder = path.slice(0, path.lastIndexOf('/') + 1);

  const open = () => void run(() => invoke('library:open', { materialId: id }));
  const preview = () => void run(() => invoke('library:preview', { materialId: id }));
  const reveal = () => void run(() => invoke('library:reveal', { materialId: id }));

  const onKeyDown = (event: KeyboardEvent) => {
    // In the menu and the button, keys do what they always do.
    if (event.target !== event.currentTarget) return;
    if (event.metaKey || event.ctrlKey || event.altKey || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault(); // Space would scroll the page
    if (event.repeat) return;
    if (event.key === 'Enter') open();
    else preview();
  };
  const onDoubleClick = (event: MouseEvent) => {
    if (!(event.target as Element).closest('select, button, a')) open();
  };

  return (
    <li tabIndex={0} aria-describedby={helpId} onKeyDown={onKeyDown} onDoubleClick={onDoubleClick}>
      <div className="row">
        <span className="file">
          {name}
          {inFolder && <span className="quiet"> in {inFolder.slice(0, -1).replaceAll('/', ' › ')}</span>}
        </span>
        <KindMenu material={material} />
        <button type="button" aria-label={`Show in Finder: ${name}`} onClick={reveal}>
          Show in Finder
        </button>
      </div>
      <ErrorText text={error} />
    </li>
  );
}

function KindMenu({ material }: { material: Material }) {
  // What she just chose, shown until the list says the same.
  const [chosen, setChosen] = useState<MaterialKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setChosen((current) => (current === material.kind ? null : current)), [material]);

  // Not with useAction: arrow keys can go through the kinds faster than each is saved, and the last one counts.
  const choose = async (kind: MaterialKind) => {
    setChosen(kind);
    setError(null);
    try {
      await invoke('library:setKind', { materialId: material.id, kind });
    } catch (thrown) {
      setChosen(null);
      setError(messageOf(thrown));
    }
  };

  return (
    <span className="kind">
      <select
        aria-label={`Kind of ${material.name}`}
        value={chosen ?? material.kind}
        onChange={(event) => void choose(event.target.value as MaterialKind)}
      >
        {Object.entries(KIND_LABELS).map(([kind, label]) => (
          <option key={kind} value={kind}>
            {label}
          </option>
        ))}
      </select>
      <ErrorText text={error} />
    </span>
  );
}
