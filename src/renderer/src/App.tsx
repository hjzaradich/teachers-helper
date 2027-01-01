import { ErrorText } from './components/ErrorText';
import { useVaultStatus } from './hooks/useVaultStatus';
import { FirstRun } from './screens/FirstRun';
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
      return (
        <main className="screen">
          <h1>Today</h1>
        </main>
      );
    default:
      return null;
  }
}
