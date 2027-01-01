import { app } from 'electron';
import { stat } from 'node:fs/promises';
import { z } from 'zod';
import { handle } from '../../ipc/register';
import type { FeatureContext, TeachingFiles } from '../context';
import type { addClaudeLab } from '../labs/labs';
import { registerAsk } from './ask';
import { registerDrafts } from './drafts';
import { HandoffEngine } from './engine';
import { HandoffFolder } from './folder';
import { handoffLists } from './store';

/** What the hand-off uses of other features. */
export interface HandoffParts {
  files: TeachingFiles;
  addClaudeLab: typeof addClaudeLab;
}

/** Called once, at start-up. */
export function registerHandoff(context: FeatureContext, parts: HandoffParts): void {
  const { vault, settings } = context;
  const handoffDir = () => settings.get().handoffDir;
  const folder = new HandoffFolder({
    dir: handoffDir,
    onResult: (batchId, bytes) => engine.fromFolder(batchId, bytes),
    onProblem: (batchId, why) => engine.foundProblem(batchId, why),
  });
  const engine: HandoffEngine = new HandoffEngine({ ctx: context, files: parts.files, folder });
  app.on('browser-window-focus', () => engine.look());

  handle(
    'handoff:get',
    z.void(),
    async () => {
      const folderOk = await isFolder(handoffDir());
      return { ...vault.read(handoffLists), folderOk, problem: engine.problem() };
    },
    { requiresUnlocked: true },
  );
  registerAsk(context, parts, engine);
  registerDrafts(context, parts, engine);
}

const isFolder = (dir: string): Promise<boolean> =>
  stat(dir).then(
    (found) => found.isDirectory(),
    () => false,
  );
