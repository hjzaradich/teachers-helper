import { AboutPanel } from '../components/AboutPanel';
import { BackupPanel } from '../components/BackupPanel';
import { ExportPanel } from '../components/ExportPanel';
import { FoldersPanel } from '../components/FoldersPanel';
import { SecurityPanel } from '../components/SecurityPanel';
import { ReminderPanel } from '../features/today/ReminderPanel';
import { SchoolDatesPanel } from '../features/today/SchoolDatesPanel';

export function Settings() {
  return (
    <main className="screen">
      <h1>Settings</h1>
      <FoldersPanel />
      <SchoolDatesPanel />
      <ReminderPanel />
      <SecurityPanel />
      <BackupPanel />
      <ExportPanel />
      <AboutPanel />
    </main>
  );
}
