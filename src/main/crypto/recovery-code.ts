import { randomBytes } from 'node:crypto';

// Crockford base32: no I, L, O or U.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const RECOVERY_CODE_PATTERN = /^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/;

const inFours = (text: string): string => text.match(/.{1,4}/g)?.join('-') ?? '';

export function generateRecoveryCode(): string {
  // 256 is a multiple of 32, so the low five bits of a random byte pick every symbol equally often.
  return inFours(Array.from(randomBytes(24), (byte) => ALPHABET[byte & 31]).join(''));
}

export function normalizeRecoveryCode(input: string): string {
  return inFours(input.toUpperCase().replace(/[\s-]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1'));
}
