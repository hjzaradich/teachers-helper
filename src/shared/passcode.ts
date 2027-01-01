export const MIN_PASSCODE_LENGTH = 6;

/** Counted in characters, so that one emoji does not count twice. */
export function isLongEnough(passcode: string): boolean {
  return [...passcode.normalize('NFC')].length >= MIN_PASSCODE_LENGTH;
}
