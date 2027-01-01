import { useState } from 'react';
import { Link } from 'react-router';
import type { LabsInvoke } from '../../../../shared/contract/labs';
import { byName, distinctNames, sameName } from '../../../../shared/labs/find';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useQuery } from '../../hooks/useQuery';
import { SavedCheck } from './SavedCheck';

export function Equipment() {
  const equipment = useQuery('labs:equipment', undefined, ['lab', 'owned_equipment']);
  return (
    <main className="screen">
      <p className="back">
        <Link to="/teaching/labs">Back to labs</Link>
      </p>
      <h1>Equipment</h1>
      <p className="help">Check off what you have. The names come from your labs.</p>
      <ErrorText text={equipment.error} />
      {equipment.data && <Boxes items={equipment.data} />}
    </main>
  );
}

function Boxes({ items }: { items: LabsInvoke['labs:equipment'][1] }) {
  // A name that no lab uses is gone from the answer once it is unticked. It stays here in case that was a mistake.
  const [unticked, setUnticked] = useState<string[]>([]);
  const names = distinctNames([...items.map(({ name }) => name), ...unticked]).sort(byName);

  const save = (name: string, owned: boolean) => {
    if (!owned) setUnticked((before) => [...before, name]);
    return invoke('labs:setOwned', { name, owned });
  };

  if (names.length === 0) return <p>Nothing to check off yet. What you list as equipment in a lab shows up here.</p>;
  return (
    <ul className="lab-equipment">
      {names.map((name) => (
        <li key={name}>
          <SavedCheck
            label={name}
            checked={items.some((item) => item.owned && sameName(item.name, name))}
            answer={items}
            save={(owned) => save(name, owned)}
          />
        </li>
      ))}
    </ul>
  );
}
