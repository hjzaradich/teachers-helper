import { isLongEnough } from '../../shared/passcode';

/** Help for the second of two passcode fields, once there is something in it to compare. */
export function mismatchHelp(passcode: string, again: string): string | undefined {
  return again !== '' && again !== passcode ? 'The two passcodes do not match yet.' : undefined;
}

export function canUsePasscode(passcode: string, again: string): boolean {
  return isLongEnough(passcode) && again === passcode;
}
