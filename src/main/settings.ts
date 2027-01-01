import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { z } from 'zod';
import type { Settings } from '../shared/types';

const folder = z.string().refine((path) => isAbsolute(path));

const fields = {
  libraryDir: folder,
  backupDir: folder,
  handoffDir: folder,
  autoLockMinutes: z.number(),
  shortcut: z.string().min(1),
  windowBounds: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).nullable(),
} satisfies { [K in keyof Settings]: z.ZodType<Settings[K]> };

export const settingsPatchSchema = z.strictObject(fields).partial();

/** Where things are kept and how the app behaves. None of it is secret, so the file is not encrypted. */
export class SettingsStore {
  private current: Settings;

  constructor(
    private readonly file: string,
    defaults: Settings,
  ) {
    this.current = withChanges(defaults, readValid(file));
  }

  get(): Settings {
    return structuredClone(this.current);
  }

  /** The new settings are on disk when this returns. If they cannot be written, nothing changes. */
  update(patch: Partial<Settings>): Settings {
    const next = withChanges(this.current, patch);
    mkdirSync(dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, JSON.stringify(next, null, 2));
    renameSync(temp, this.file);
    this.current = next;
    return this.get();
  }
}

function withChanges(settings: Settings, patch: Partial<Settings>): Settings {
  const given = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
  const next: Settings = { ...settings, ...given };
  next.autoLockMinutes = Math.min(60, Math.max(5, Math.round(next.autoLockMinutes)));
  return next;
}

/** The settings in the file that can be used. A missing or damaged file has none. */
function readValid(file: string): Partial<Settings> {
  let saved: unknown;
  try {
    saved = JSON.parse(readFileSync(file, 'utf8'));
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
