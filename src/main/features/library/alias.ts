import { open } from 'node:fs/promises';

// How the files start in which a Mac keeps a bookmark.
const START = Buffer.from('book\0\0\0\0mark\0\0\0\0');

/**
 * True for an alias made in Finder. To every step on the disk it is an ordinary file, but a Mac that opens it
 * goes to where it leads. This reads the file, so one that `isAway` is downloaded first, which can take long.
 */
export async function isAlias(path: string): Promise<boolean> {
  const file = await open(path, 'r');
  try {
    if (!(await file.stat()).isFile()) return false; // a document that is a folder
    const { buffer } = await file.read(Buffer.alloc(START.length), 0, START.length, 0);
    return buffer.equals(START);
  } finally {
    await file.close();
  }
}
