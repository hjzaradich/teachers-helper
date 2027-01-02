import type { Sample } from '../../../../shared/contract/samples';
import { invoke } from '../../api';
import { pdfThumb, prepareImage } from '../../sample-image';
import { openSince } from './lock-watch';

/**
 * The thumbnail of a sample, a JPEG. One that has none, as in the practice class, gets it here and keeps it.
 * Rejects if the sample cannot be opened.
 */
export async function thumbOf({ id, type }: Pick<Sample, 'id' | 'type'>): Promise<Uint8Array> {
  const isOpen = openSince();
  const kept = await invoke('samples:thumb', { id });
  if (kept) return kept;
  const bytes = await invoke('samples:bytes', { id });
  const thumb =
    type === 'application/pdf' ? await pdfThumb(bytes) : (await prepareImage(new Blob([new Uint8Array(bytes)]))).thumb;
  // One that cannot be kept is made again the next time.
  if (isOpen()) await invoke('samples:setThumb', { id, thumb }).catch(() => {});
  return thumb;
}
