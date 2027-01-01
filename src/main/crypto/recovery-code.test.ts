import { describe, expect, it } from 'vitest';
import { generateRecoveryCode, normalizeRecoveryCode, RECOVERY_CODE_PATTERN } from './recovery-code';

describe('recovery code', () => {
  it('generates six groups of four', () => {
    expect(generateRecoveryCode()).toMatch(RECOVERY_CODE_PATTERN);
  });

  // Review Focus 3
  it('forgives case, spacing and look-alike letters', () => {
    expect(normalizeRecoveryCode(' o0il abcd-efgh 2345 6789 wxyz ')).toBe('0011-ABCD-EFGH-2345-6789-WXYZ');
  });
});
