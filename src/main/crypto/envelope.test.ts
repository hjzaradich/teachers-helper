import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptBytes, encryptBytes } from './envelope';
import { IntegrityError } from './errors';

describe('envelope', () => {
  it('round-trips and is bound to its label', () => {
    const key = randomBytes(32);
    const env = encryptBytes(key, Buffer.from('hello'), 'vault');
    expect(env.subarray(0, 4).toString()).toBe('THV1');
    expect(env.length).toBe(4 + 12 + 16 + 5);
    expect(decryptBytes(key, env, 'vault').toString()).toBe('hello');
    expect(() => decryptBytes(key, env, 'datakey')).toThrow(IntegrityError);
  });

  it('rejects a flipped bit, a truncated file, an empty file and a wrong key', () => {
    const key = randomBytes(32);
    const env = encryptBytes(key, Buffer.from('hello'), 'vault');
    const flipped = Buffer.from(env);
    flipped[flipped.length - 1] ^= 1;
    for (const bad of [flipped, env.subarray(0, 20), Buffer.alloc(0)]) {
      expect(() => decryptBytes(key, bad, 'vault')).toThrow(IntegrityError);
    }
    expect(() => decryptBytes(randomBytes(32), env, 'vault')).toThrow(IntegrityError);
  });

  it('rejects a flipped bit in the magic, the iv or the tag', () => {
    const key = randomBytes(32);
    const env = encryptBytes(key, Buffer.from('hello'), 'vault');
    for (const offset of [0, 4, 16]) {
      const flipped = Buffer.from(env);
      flipped[offset] ^= 1;
      expect(() => decryptBytes(key, flipped, 'vault')).toThrow(IntegrityError);
    }
  });

  it('never produces the same output twice', () => {
    const key = randomBytes(32);
    expect(encryptBytes(key, Buffer.from('x'), 'vault').equals(encryptBytes(key, Buffer.from('x'), 'vault'))).toBe(false);
  });
});
