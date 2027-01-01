import { app } from 'electron';

/** The only place that asks which system this is. */
export const isMac = process.platform === 'darwin';

/** Only for trying the app from source. The Mac is the one system it is made for. */
export const isWindows = process.platform === 'win32';

/**
 * Whether the Mac's dictation works without sending what is said anywhere, which takes Apple silicon,
 * also when the Intel build runs there. Only then does the app suggest it.
 */
export const dictationStaysOnMac = isMac && (process.arch === 'arm64' || app.runningUnderARM64Translation);
