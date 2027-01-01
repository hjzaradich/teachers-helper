import { AboutPanel } from '../components/AboutPanel';
import { BackupPanel } from '../components/BackupPanel';
import { ExportPanel } from '../components/ExportPanel';
import { FoldersPanel } from '../components/FoldersPanel';
import { SecurityPanel } from '../components/SecurityPanel';

export function Settings() {
  return (
    <main className="screen">
      <h1>Settings</h1>
      <FoldersPanel />
      <SecurityPanel />
      <BackupPanel />
      <ExportPanel />
      <AboutPanel />
    </main>
  );
}
