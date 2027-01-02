import { session, type Session } from 'electron';

/**
 * The session of every window. The name has no `persist:` in front, so Chromium keeps the session in
 * memory. In the default session it writes what a page holds, such as a picture of a work sample, to
 * the disk as it is when memory runs short.
 */
export const APP_PARTITION = 'app';

export const appSession = (): Session => session.fromPartition(APP_PARTITION);
