import { expect, test } from 'vitest';
import { requestSchema } from './formats';
import { SAMPLES_DIR, sampleRequests } from './samples';

const requests = sampleRequests();

test.each(Object.keys(requests))('the sample request for %s is the one this code makes', async (name) => {
  expect(requestSchema.parse(requests[name])).toEqual(requests[name]);
  // After a wanted change, `npx vitest run src/main/handoff -u` rewrites the file.
  await expect(`${JSON.stringify(requests[name], null, 2)}\n`).toMatchFileSnapshot(`${SAMPLES_DIR}/${name}/request.json`);
});
