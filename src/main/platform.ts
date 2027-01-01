/** The only place that asks which system this is. */
export const isMac = process.platform === 'darwin';

/** Only for trying the app from source. The Mac is the one system it is made for. */
export const isWindows = process.platform === 'win32';
