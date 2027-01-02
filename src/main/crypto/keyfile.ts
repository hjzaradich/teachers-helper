import { createHmac, randomBytes, scryptSync } from 'node:crypto';
import { z } from 'zod';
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
  /** Shows whether `recovery` is as it was made, without the code. A file from before 0.2.0 has none. */
  recoveryCheck?: string; // base64
}

const LABEL = 'datakey';
const DATA_KEY_BYTES = 32;
const SALT_BYTES = 16;
const MAX_KDF_MEMORY = 256 * 1024 * 1024;
// The envelope adds 32 bytes (magic, iv, tag) to the data key.
const WRAPPED_BYTES = 32 + DATA_KEY_BYTES;

const wrappedKeySchema = z.looseObject({ salt: z.string(), wrapped: z.string() });

// The limits keep a damaged file from freezing the app or asking for more memory than deriveKey allows.
const keyFileSchema = z.looseObject({
  version: z.literal(1),
  kdf: z
    .looseObject({
      name: z.literal('scrypt'),
      N: z.int().min(1024).max(2 ** 20),
      r: z.int().min(1).max(32),
      p: z.int().min(1).max(4),
    })
    .refine(({ N, r, p }) => Number.isInteger(Math.log2(N)) && 128 * r * (N + p + 2) <= MAX_KDF_MEMORY),
  passcode: wrappedKeySchema,
  recovery: wrappedKeySchema,
  recoveryCheck: z.string().optional(),
});

/** Throws IntegrityError unless the text is a keys file this app could have written. Unknown fields are kept. */
export function parseKeyFile(text: string): KeyFile {
  try {
    return keyFileSchema.parse(JSON.parse(text));
  } catch (error) {
    throw new IntegrityError('The keys file is damaged', { cause: error });
  }
}

/** True if both wrapped keys have the right size, so that only the secret decides whether they open. */
export function isWhole({ passcode, recovery }: KeyFile): boolean {
  return [passcode, recovery].every((part) => {
    try {
      unpack(part);
      return true;
    } catch {
      return false;
    }
  });
}

// NFC only: the same accented passcode can be typed in two forms. Nothing is trimmed.
const normalizePasscode = (passcode: string): string => passcode.normalize('NFC');

function deriveKey(secret: string, salt: Buffer, { N, r, p }: KdfParams): Buffer {
  return scryptSync(secret, salt, 32, { N, r, p, maxmem: MAX_KDF_MEMORY });
}

function wrap(dataKey: Buffer, secret: string, kdf: KdfParams): WrappedKey {
  const salt = randomBytes(SALT_BYTES);
  const kek = deriveKey(secret, salt, kdf);
  const wrapped = encryptBytes(kek, dataKey, LABEL);
  kek.fill(0);
  return { salt: salt.toString('base64'), wrapped: wrapped.toString('base64') };
}

function unpack({ salt, wrapped }: WrappedKey): { envelope: Buffer; saltBytes: Buffer } {
  const envelope = Buffer.from(wrapped, 'base64');
  const saltBytes = Buffer.from(salt, 'base64');
  assertEnvelope(envelope);
  if (envelope.length !== WRAPPED_BYTES || saltBytes.length !== SALT_BYTES) {
    throw new IntegrityError('The wrapped key or its salt is the wrong size');
  }
  return { envelope, saltBytes };
}

function unwrap(part: WrappedKey, secret: string, kdf: KdfParams): Buffer {
  const { envelope, saltBytes } = unpack(part);
  const kek = deriveKey(secret, saltBytes, kdf);
  try {
    return decryptBytes(kek, envelope, LABEL);
  } catch (error) {
    if (!(error instanceof IntegrityError)) throw error;
    // Size and magic are right, so this is taken to be a wrong secret. Altered bytes look the same.
    throw new WrongSecretError('That passcode or recovery code is not right');
  } finally {
    kek.fill(0);
  }
}

function checkOf(dataKey: Buffer, { salt, wrapped }: WrappedKey, { name, N, r, p }: KdfParams): string {
  return createHmac('sha256', dataKey).update(JSON.stringify([salt, wrapped, name, N, r, p])).digest('base64');
}

/**
 * False if the recovery code can no longer open this file. The passcode still can, so nobody would
 * notice until the code is needed.
 */
export function recoveryIsIntact({ recovery, kdf, recoveryCheck }: KeyFile, dataKey: Buffer): boolean {
  return recoveryCheck === undefined || recoveryCheck === checkOf(dataKey, recovery, kdf);
}

export function createKeyFile(
  passcode: string,
  recoveryCode: string,
  kdf: KdfParams = DEFAULT_KDF,
): { keyFile: KeyFile; dataKey: Buffer } {
  const dataKey = randomBytes(DATA_KEY_BYTES);
  const recovery = wrap(dataKey, normalizeRecoveryCode(recoveryCode), kdf);
  const keyFile: KeyFile = {
    version: 1,
    kdf: { ...kdf },
    passcode: wrap(dataKey, normalizePasscode(passcode), kdf),
    recovery,
    recoveryCheck: checkOf(dataKey, recovery, kdf),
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

export function rewrapRecoveryCode(keyFile: KeyFile, dataKey: Buffer, newCode: string): KeyFile {
  const recovery = wrap(dataKey, normalizeRecoveryCode(newCode), keyFile.kdf);
  return { ...keyFile, recovery, recoveryCheck: checkOf(dataKey, recovery, keyFile.kdf) };
}
