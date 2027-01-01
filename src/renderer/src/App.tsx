import { ErrorText } from './components/ErrorText';
import { useVaultStatus } from './hooks/useVaultStatus';
import { FirstRun } from './screens/FirstRun';
import { Today } from './screens/Today';
import { Unlock } from './screens/Unlock';

export function App() {
  const status = useVaultStatus();
  if (status === 'unknown') {
    return (
      <main className="card">
        <h1>Teacher's Helper</h1>
        <ErrorText text="Teacher's Helper could not check your data. Quit it and open it again." />
      </main>
    );
  }
  switch (status?.state) {
    case 'none':
      return <FirstRun />;
    case 'locked':
      return <Unlock />;
    case 'unlocked':
      return <Today />;
    default:
      return null;
  }
}
