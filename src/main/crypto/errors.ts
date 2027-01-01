/** The bytes are not what was written: damaged, cut short, or not ours. */
export class IntegrityError extends Error {
  override name = 'IntegrityError';
}

/** The passcode or recovery code does not open the key file. */
export class WrongSecretError extends Error {
  override name = 'WrongSecretError';
}
