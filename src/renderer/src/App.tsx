import { useVaultStatus } from './hooks/useVaultStatus';
import { FirstRun } from './screens/FirstRun';
import { Unlock } from './screens/Unlock';

export function App() {
  const status = useVaultStatus();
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
