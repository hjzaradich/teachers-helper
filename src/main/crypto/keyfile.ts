import { randomBytes, scryptSync } from 'node:crypto';
import { assertEnvelope, decryptBytes, encryptBytes } from './envelope';
import { IntegrityError, WrongSecretError } from './errors';
import { normalizeRecoveryCode } from './recovery-code';

export interface KdfParams {
  name: 'scrypt';
  N: number;
  r: number;
  p: number;
}

export const DEFAULT_KDF: KdfParams = { name: 'scrypt', N: 131072, r: 8, p: 1 };

export interface WrappedKey {
  salt: string; // base64
  wrapped: string; // base64
}

export interface KeyFile {
  version: 1;
  kdf: KdfParams;
  passcode: WrappedKey;
  recovery: WrappedKey;
}

const LABEL = 'datakey';
const DATA_KEY_BYTES = 32;
const SALT_BYTES = 16;
// The envelope adds 32 bytes (magic, iv, tag) to the data key.
const WRAPPED_BYTES = 32 + DATA_KEY_BYTES;

// NFC only: the same accented passcode can be typed in two forms. Nothing is trimmed.
const normalizePasscode = (passcode: string): string => passcode.normalize('NFC');

function deriveKey(secret: string, salt: Buffer, { N, r, p }: KdfParams): Buffer {
  return scryptSync(secret, salt, 32, { N, r, p, maxmem: 256 * 1024 * 1024 });
}

function wrap(dataKey: Buffer, secret: string, kdf: KdfParams): WrappedKey {
  const salt = randomBytes(SALT_BYTES);
  const wrapped = encryptBytes(deriveKey(secret, salt, kdf), dataKey, LABEL);
  return { salt: salt.toString('base64'), wrapped: wrapped.toString('base64') };
}

function unwrap({ salt, wrapped }: WrappedKey, secret: string, kdf: KdfParams): Buffer {
  const envelope = Buffer.from(wrapped, 'base64');
  const saltBytes = Buffer.from(salt, 'base64');
  assertEnvelope(envelope);
  if (envelope.length !== WRAPPED_BYTES || saltBytes.length !== SALT_BYTES) {
    throw new IntegrityError('The wrapped key or its salt is the wrong size');
  }
  const kek = deriveKey(secret, saltBytes, kdf);
  try {
    return decryptBytes(kek, envelope, LABEL);
  } catch (error) {
    if (!(error instanceof IntegrityError)) throw error;
    // Size and magic are right, so this is taken to be a wrong secret. Altered bytes look the same.
    throw new WrongSecretError('That passcode or recovery code is not right');
  }
}

export function createKeyFile(
  passcode: string,
  recoveryCode: string,
  kdf: KdfParams = DEFAULT_KDF,
): { keyFile: KeyFile; dataKey: Buffer } {
  const dataKey = randomBytes(DATA_KEY_BYTES);
  const keyFile: KeyFile = {
    version: 1,
    kdf: { ...kdf },
    passcode: wrap(dataKey, normalizePasscode(passcode), kdf),
    recovery: wrap(dataKey, normalizeRecoveryCode(recoveryCode), kdf),
  };
  return { keyFile, dataKey };
}

export function unlockWithPasscode(keyFile: KeyFile, passcode: string): Buffer {
  return unwrap(keyFile.passcode, normalizePasscode(passcode), keyFile.kdf);
}

export function unlockWithRecoveryCode(keyFile: KeyFile, code: string): Buffer {
  return unwrap(keyFile.recovery, normalizeRecoveryCode(code), keyFile.kdf);
}

export function rewrapPasscode(keyFile: KeyFile, dataKey: Buffer, newPasscode: string): KeyFile {
  return { ...keyFile, passcode: wrap(dataKey, normalizePasscode(newPasscode), keyFile.kdf) };
}
