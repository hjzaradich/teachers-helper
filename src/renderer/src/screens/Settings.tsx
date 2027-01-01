import { BackupPanel } from '../components/BackupPanel';
import { ExportPanel } from '../components/ExportPanel';

export function Settings() {
  return (
    <main className="screen">
      <h1>Settings</h1>
      <BackupPanel />
      <ExportPanel />
    </main>
  );
}
