import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { z } from 'zod';
import type { Settings } from '../shared/types';

export const folderSchema = z.string().refine((path) => isAbsolute(path));

const fields = {
  libraryDir: folderSchema,
  backupDir: folderSchema,
  handoffDir: folderSchema,
  autoLockMinutes: z.number(),
  shortcut: z.string().min(1),
  windowBounds: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).nullable(),
  reminderTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
} satisfies { [K in keyof Settings]: z.ZodType<Settings[K]> };

/** What a screen can change. Not the shortcut, which `capture:setShortcut` checks first. */
export const settingsPatchSchema = z.strictObject(fields).omit({ shortcut: true }).partial();

/** Where things are kept and how the app behaves. None of it is secret, so the file is not encrypted. */
export class SettingsStore {
  private current: Settings;
  /** False while the file is there but could not be read. Writing then would lose what it holds. */
  private fileRead = true;
  private readonly listeners: (() => void)[] = [];

  constructor(
    private readonly file: string,
    defaults: Settings,
  ) {
    this.current = defaults;
    try {
      this.current = withChanges(defaults, readValid(file));
    } catch (error) {
      this.fileRead = false;
      // The code only: the full message names the folder.
      console.error('The settings file could not be read', (error as NodeJS.ErrnoException).code);
    }
  }

  get(): Settings {
    return structuredClone(this.current);
  }

  /** The new settings are on disk when this returns. If they cannot be written, nothing changes. */
  update(patch: Partial<Settings>): Settings {
    // Throws if the file still cannot be read. Until it can, `current` holds the defaults.
    const before = this.fileRead ? this.current : withChanges(this.current, readValid(this.file));
    const next = withChanges(before, patch);
    mkdirSync(dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, JSON.stringify(next, null, 2));
    renameSync(temp, this.file);
    this.current = next;
    this.fileRead = true;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        // The settings are saved by now, so a faulty listener must not make it look failed.
        console.error('A change of the settings could not be followed:', error instanceof Error ? error.name : 'unknown');
      }
    }
    return this.get();
  }

  /** Calls `fn` after every change that was saved. */
  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }
}

function withChanges(settings: Settings, patch: Partial<Settings>): Settings {
  const given = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
  const next: Settings = { ...settings, ...given };
  next.autoLockMinutes = Math.min(60, Math.max(5, Math.round(next.autoLockMinutes)));
  return next;
}

/** The settings in the file that can be used. A missing or damaged file has none. Throws if it cannot be read. */
function readValid(file: string): Partial<Settings> {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  let saved: unknown;
  try {
    saved = JSON.parse(text);
  } catch {
    return {};
  }
  if (typeof saved !== 'object' || saved === null) return {};
  const values = saved as Record<string, unknown>;
  const valid = Object.entries(fields).flatMap(([key, schema]) => {
    const parsed = schema.safeParse(values[key]);
    return parsed.success ? [[key, parsed.data]] : [];
  });
  return Object.fromEntries(valid);
}
