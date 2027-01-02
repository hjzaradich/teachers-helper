// Work samples. Every channel needs the vault unlocked.

export interface Sample {
  id: string;
  studentId: string;
  assignmentId: string | null;
  title: string;
  type: 'image/jpeg' | 'application/pdf';
  day: string;
  hasThumb: boolean;
}

export interface SamplesInvoke {
  'samples:list': [{ studentId: string }, Sample[]];
  'samples:add': [
    { studentId: string; assignmentId: string | null; title: string; type: Sample['type']; bytes: Uint8Array; thumb: Uint8Array },
    { id: string },
  ];
  'samples:setThumb': [{ id: string; thumb: Uint8Array }, void];
  'samples:thumb': [{ id: string }, Uint8Array | null];
  'samples:bytes': [{ id: string }, Uint8Array];
  'samples:update': [{ id: string; title: string; assignmentId: string | null }, void];
  'samples:delete': [{ id: string }, void];
  /** A JPEG. Mac only. */
  'samples:readHeic': [{ path: string }, Uint8Array];
}

export const SAMPLES_CHANNELS: Record<keyof SamplesInvoke, true> = {
  'samples:list': true,
  'samples:add': true,
  'samples:setThumb': true,
  'samples:thumb': true,
  'samples:bytes': true,
  'samples:update': true,
  'samples:delete': true,
  'samples:readHeic': true,
};
