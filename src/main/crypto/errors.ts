/** The bytes are not what was written: damaged, cut short, or not ours. */
export class IntegrityError extends Error {
  override name = 'IntegrityError';
}

/** Neither the keys file nor its copy can be used. This says nothing about the data file. */
export class KeysUnusableError extends IntegrityError {
  override name = 'KeysUnusableError';
}

/** The passcode or recovery code does not open the key file. */
export class WrongSecretError extends Error {
  override name = 'WrongSecretError';
}
