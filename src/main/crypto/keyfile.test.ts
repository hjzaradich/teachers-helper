import { describe, expect, it } from 'vitest';
import { IntegrityError, WrongSecretError } from './errors';
import {
  createKeyFile,
  rewrapPasscode,
  unlockWithPasscode,
  unlockWithRecoveryCode,
  type KdfParams,
  type KeyFile,
} from './keyfile';
import { generateRecoveryCode } from './recovery-code';

// Cheap derivation, so the tests stay quick.
const FAST: KdfParams = { name: 'scrypt', N: 1024, r: 8, p: 1 };

describe('key file', () => {
  it('unlocks with the passcode or the recovery code, and nothing else', () => {
    const code = generateRecoveryCode();
    const { keyFile, dataKey } = createKeyFile('correct horse', code, FAST);
    expect(dataKey).toHaveLength(32);
    expect(unlockWithPasscode(keyFile, 'correct horse').equals(dataKey)).toBe(true);
    expect(unlockWithRecoveryCode(keyFile, code.toLowerCase().replaceAll('-', ' ')).equals(dataKey)).toBe(true);
    expect(() => unlockWithPasscode(keyFile, 'correct horsf')).toThrow(WrongSecretError);
    expect(JSON.parse(JSON.stringify(keyFile))).toEqual(keyFile);
  });

  it('uses the strong settings by default', () => {
    expect(createKeyFile('correct horse', generateRecoveryCode()).keyFile.kdf).toEqual({ name: 'scrypt', N: 131072, r: 8, p: 1 });
  });

  // Review Focus 3
  it('treats composed and decomposed accents as the same passcode, and spaces as significant', () => {
    const { keyFile, dataKey } = createKeyFile('Ame\u0301lie42\u{1F9EA}', generateRecoveryCode(), FAST);
    expect(unlockWithPasscode(keyFile, 'Am\u00e9lie42\u{1F9EA}').equals(dataKey)).toBe(true);
    expect(() => unlockWithPasscode(keyFile, ' Am\u00e9lie42\u{1F9EA}')).toThrow(WrongSecretError);
  });

  it('rewraps for a new passcode without changing the data key, the recovery code or unknown fields', () => {
    const code = generateRecoveryCode();
    const { keyFile, dataKey } = createKeyFile('first-pass', code, FAST);
    const next = rewrapPasscode({ ...keyFile, future: 1 } as KeyFile, dataKey, 'second-pass');
    expect(() => unlockWithPasscode(next, 'first-pass')).toThrow(WrongSecretError);
    expect(unlockWithPasscode(next, 'second-pass').equals(dataKey)).toBe(true);
    expect(unlockWithRecoveryCode(next, code).equals(dataKey)).toBe(true);
    expect(next).toHaveProperty('future', 1);
  });

  it('reports a cut-off or overwritten wrapped key as damage, not as a wrong passcode', () => {
    const { keyFile } = createKeyFile('correct horse', generateRecoveryCode(), FAST);
    for (const wrapped of ['', Buffer.alloc(64).toString('base64')]) {
      const damaged = { ...keyFile, passcode: { ...keyFile.passcode, wrapped } };
      expect(() => unlockWithPasscode(damaged, 'correct horse')).toThrow(IntegrityError);
    }
  });
});
