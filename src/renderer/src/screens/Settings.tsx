import { AboutPanel } from '../components/AboutPanel';
import { BackupPanel } from '../components/BackupPanel';
import { ExportPanel } from '../components/ExportPanel';
import { FoldersPanel } from '../components/FoldersPanel';
import { SecurityPanel } from '../components/SecurityPanel';
import { CaptureSettings } from '../features/capture/CaptureSettings';
import { StudentDataPanel } from '../features/people/StudentDataPanel';
import { TagSettings } from '../features/people/TagSettings';
import { ReminderPanel } from '../features/today/ReminderPanel';
import { SchoolDatesPanel } from '../features/today/SchoolDatesPanel';

export function Settings() {
  return (
    <main className="screen">
      <h1>Settings</h1>
      <FoldersPanel />
      <SchoolDatesPanel />
      <ReminderPanel />
      <CaptureSettings />
      <TagSettings />
      <SecurityPanel />
      <BackupPanel />
      <ExportPanel />
      <StudentDataPanel />
      <AboutPanel />
    </main>
  );
}
