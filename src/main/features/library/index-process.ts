import { utilityProcess, type UtilityProcess } from 'electron';
import workerPath from './index-worker?modulePath';

/** Starts the process that reads and searches the library. Only once the app is ready. */
export function forkIndexWorker(): UtilityProcess {
  // Nobody reads what it prints, and what a PDF reader prints could quote the file.
  return utilityProcess.fork(workerPath, [], { serviceName: 'Library index', stdio: 'ignore' });
}
