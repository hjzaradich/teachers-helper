import { nativeImage } from 'electron';
import { open } from 'node:fs/promises';
import { z } from 'zod';
import { BAD_PICTURE } from '../../../shared/samples/limits';
import { logFailure } from '../../failures';
import { answer } from '../../ipc/answer';
import { PlainError } from '../../plain-error';
import { isMac } from '../../platform';
import type { FeatureContext } from '../context';
import { HEIC_HEAD, isHeic } from './check-file';
import {
  addSample,
  deleteSample,
  listSamples,
  readSampleBytes,
  readThumb,
  setThumb,
  updateSample,
} from './samples';

const NOT_ON_MAC = 'HEIC photos can only be read on a Mac. Save the photo as a JPEG, and add that.';
// More than is stored, so that the window makes the picture smaller and not larger.
const HEIC_SIDE = 4000;
const HEIC_QUALITY = 95;

const id = z.string();
const byId = z.strictObject({ id });
const bytes = z.instanceof(Uint8Array);
// Far above what is allowed, which saving says in words.
const title = z.string().max(10_000);

/** Called once, at start-up. */
export function registerSamples(ctx: FeatureContext): void {
  const { vault, holdQuit } = ctx;

  let lastAdd: Promise<unknown> = Promise.resolve();

  answer('samples:list', z.strictObject({ studentId: id }), ({ studentId }) =>
    vault.read((db) => listSamples(db, studentId)),
  );
  answer(
    'samples:add',
    z.strictObject({
      studentId: id,
      assignmentId: id.nullable(),
      title,
      type: z.enum(['image/jpeg', 'application/pdf']),
      bytes,
      thumb: bytes,
    }),
    (input) => {
      const added = lastAdd.then(() => addSample(ctx, input));
      lastAdd = added.catch(() => {});
      return holdQuit(added);
    },
  );
  answer('samples:setThumb', z.strictObject({ id, thumb: bytes }), (req) => holdQuit(setThumb(ctx, req.id, req.thumb)));
  answer('samples:thumb', byId, (req) => readThumb(ctx, req.id));
  answer('samples:bytes', byId, (req) => readSampleBytes(ctx, req.id));
  answer('samples:update', z.strictObject({ id, title, assignmentId: id.nullable() }), (input) =>
    // The timeline shows the title too.
    vault.write((db) => updateSample(db, input), ['sample']),
  );
  answer('samples:delete', byId, (req) => holdQuit(deleteSample(ctx, req.id)));
  answer('samples:readHeic', z.strictObject({ path: z.string() }), ({ path }) => readHeic(path));
}

/** From her own file, by the system, which also turns it upright. */
async function readHeic(path: string): Promise<Buffer> {
  if (!isMac) throw new PlainError(NOT_ON_MAC);
  try {
    if (!isHeic(await readHead(path))) throw new PlainError(BAD_PICTURE);
    const picture = await nativeImage.createThumbnailFromPath(path, { width: HEIC_SIDE, height: HEIC_SIDE });
    const jpeg = picture.toJPEG(HEIC_QUALITY);
    if (jpeg.length === 0) throw new PlainError(BAD_PICTURE);
    return jpeg;
  } catch (error) {
    if (!(error instanceof PlainError)) logFailure('A HEIC photo could not be read', error);
    throw new PlainError(BAD_PICTURE);
  }
}

async function readHead(path: string): Promise<Buffer> {
  const file = await open(path);
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(HEIC_HEAD), 0, HEIC_HEAD, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}
