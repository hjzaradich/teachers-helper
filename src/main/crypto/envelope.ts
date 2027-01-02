import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { IntegrityError } from './errors';

// Layout: magic | iv | auth tag | ciphertext.
const MAGIC = Buffer.from('THV1');
const IV_END = MAGIC.length + 12;
const HEADER_END = IV_END + 16;
const PIECE = 16 * 1024;

export function encryptBytes(key: Buffer, plaintext: Uint8Array, label: string): Buffer {
  const iv = randomBytes(IV_END - MAGIC.length);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(label));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ciphertext]);
}

/** Catches damage that can be seen without the key. */
export function assertEnvelope(envelope: Uint8Array): void {
  if (envelope.length < HEADER_END || !MAGIC.equals(envelope.subarray(0, MAGIC.length))) {
    throw new IntegrityError('Not an encrypted envelope');
  }
}

export function decryptBytes(key: Buffer, envelope: Uint8Array, label: string): Buffer {
  assertEnvelope(envelope);
  const decipher = createDecipheriv('aes-256-gcm', key, envelope.subarray(MAGIC.length, IV_END), {
    authTagLength: HEADER_END - IV_END,
  });
  decipher.setAAD(Buffer.from(label));
  decipher.setAuthTag(envelope.subarray(IV_END, HEADER_END));
  const ciphertext = envelope.subarray(HEADER_END);
  const plain = Buffer.alloc(ciphertext.length);
  try {
    // In pieces, because Node leaves a plain copy of each in memory that it has freed and uses again.
    for (let at = 0; at < ciphertext.length; at += PIECE) {
      const piece = decipher.update(ciphertext.subarray(at, at + PIECE));
      plain.set(piece, at);
      piece.fill(0);
    }
    decipher.final();
    return plain;
  } catch {
    plain.fill(0);
    throw new IntegrityError('The encrypted data does not match its tag');
  }
}
