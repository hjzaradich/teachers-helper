// TEMPORARY. Stands in for the encrypted files of vault/attachments.ts until Task F4 joins, and is
// to be deleted then. It keeps the samples in memory only, so they are gone after a restart, and
// nothing of them is ever written to disk.
import type { AttachmentStore } from './context';

export function memoryAttachments(): AttachmentStore {
  const files = new Map<string, Buffer>();
  return {
    write: async (id, part, _key, bytes) => void files.set(`${id}.${part}`, Buffer.from(bytes)),
    read: async (id, part) => files.get(`${id}.${part}`) ?? null,
    remove: async (ids) => {
      for (const id of ids) for (const part of ['file', 'thumb']) files.delete(`${id}.${part}`);
    },
  };
}
