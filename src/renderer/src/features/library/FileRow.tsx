import { useEffect, useState } from 'react';
import type { Material, MaterialKind } from '../../../../shared/contract/library';
import { KIND_LABELS } from '../../../../shared/library/kinds';
import { invoke, messageOf } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useFileRow } from './useFileRow';

/** One file, with its kind. `helpId` names the text about its keys. */
export function FileRow({ material, helpId }: { material: Material; helpId: string }) {
  const { id, name, path } = material;
  const { error, run, row } = useFileRow(id, helpId);
  const inFolder = path.slice(0, path.lastIndexOf('/') + 1);

  const reveal = () => void run(() => invoke('library:reveal', { materialId: id }));

  return (
    <li {...row}>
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
